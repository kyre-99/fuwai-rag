"""Service for processing uploaded PDFs and extracting case information."""
import re
import json
import requests  # For sync HTTP calls (LLM extraction)
import httpx     # For async HTTP calls (MinerU service)
import asyncio
from typing import List, Optional, Tuple
from sqlalchemy.orm import Session

from ..models.case import ClinicalCase, SourceType, ProcessingStatus
from ..models.user_config import UserApiConfig


class CaseProcessor:
    """Process clinical cases from parsed markdown."""

    @staticmethod
    def split_cases(markdown: str) -> List[Tuple[str, int, str]]:
        """
        Split markdown into individual cases based on '病历摘要' markers.
        Returns list of (title, case_number, content) tuples.
        """
        # 跳过前言、目录等内容，直接找病例开始
        # 病例通常以"病历摘要"开始
        # Pattern: 匹配 "# 病历摘要" 或 "# 一、病历摘要" 或 "一、病历摘要" 等格式
        pattern = r'(?=\n#\s*(?:一、|二、|三、|四、|五、)?\s*病历摘要|\n病历摘要)'

        parts = re.split(pattern, markdown)

        cases = []
        for i, part in enumerate(parts):
            if not part.strip():
                continue

            content = part.strip()

            # 跳过太短的内容（可能是前言、目录等）
            if len(content) < 500:
                continue

            # 提取病例标题和编号
            title = None
            case_num = i + 1

            # 尝试从内容中找病例标题
            # Format 1: 在病历摘要之前有标题，如 "病例1　主动脉窦部血栓形成继发急性心肌梗死"
            # 通常标题在第一个"病历摘要"之前
            first_line = content.split('\n')[0] if content else ''

            # 查找"病例X"格式的标题
            case_title_match = re.search(
                r'病例\s*(\d+)[\s　]+([^\n]+)',
                content[:500]  # 在前500字符内搜索
            )
            if case_title_match:
                case_num = int(case_title_match.group(1))
                title = case_title_match.group(2).strip()
                # 清理标题中的页码等
                title = re.sub(r'\s*…\s*\d+\s*$', '', title)
                title = re.sub(r'\s+P?\d+\s*$', '', title)

            # 如果没找到标题，尝试用入院诊断
            if not title:
                diag_match = re.search(
                    r'(?:入院诊断|诊断)[：:\s]*\n[#\s]*([^\n]+)',
                    content
                )
                if diag_match:
                    title = diag_match.group(1).strip()
                    title = re.sub(r'^[\d\.\s]+', '', title)

            # 如果还是没有标题，用"病例 X"
            if not title:
                title = f"病例 {case_num}"

            # 只添加有实际病例内容的部分（包含患者信息）
            if re.search(r'患者(男性|女性)', content):
                cases.append((title, case_num, content))

        return cases

    @staticmethod
    def extract_images(markdown: str) -> List[str]:
        """Extract all image URLs from markdown (including base64 data URLs)."""
        # Match both http/https URLs and base64 data URLs
        pattern = r'!\[.*?\]\((data:image/[^)]+|https?://[^\s\)]+)\)'
        return re.findall(pattern, markdown)

    @staticmethod
    def extract_patient_info(markdown: str) -> dict:
        """Extract basic patient information using regex."""
        info = {}

        # Age and gender
        age_gender = re.search(
            r'患者(男性|女性)[，,]\s*(\d+)\s*岁',
            markdown
        )
        if age_gender:
            info['patient_gender'] = '男' if age_gender.group(1) == '男性' else '女'
            info['patient_age'] = int(age_gender.group(2))

        # Height
        height = re.search(r'身高\s*(\d+(?:\.\d+)?)\s*cm', markdown, re.IGNORECASE)
        if height:
            info['patient_height'] = float(height.group(1))

        # Weight
        weight = re.search(r'体重\s*(\d+(?:\.\d+)?)\s*kg', markdown, re.IGNORECASE)
        if weight:
            info['patient_weight'] = float(weight.group(1))

        # BMI
        bmi = re.search(r'BMI\s*(\d+(?:\.\d+)?)', markdown)
        if bmi:
            info['patient_bmi'] = float(bmi.group(1))

        return info

    @staticmethod
    def extract_diagnosis(markdown: str) -> dict:
        """Extract diagnosis information."""
        result = {}

        # 入院诊断 - handle both "入院诊断：" and "# 入院诊断：" formats
        admission_match = re.search(
            r'#?\s*入院诊断[：:\s]*\n([\s\S]*?)(?=\n#\s*[^\s]|入院后|辅助检查|\Z)',
            markdown
        )
        if admission_match:
            raw_diagnoses = admission_match.group(1)
            # Clean up: remove markdown headings, empty lines, and numbering
            diagnoses = []
            for line in raw_diagnoses.split('\n'):
                line = line.strip()
                # Skip empty lines and heading-like lines
                if not line or line.startswith('#'):
                    continue
                # Remove leading numbers and dots (e.g., "1." or "1、")
                line = re.sub(r'^[\d]+\s*[\.、\s]*', '', line)
                if line:
                    diagnoses.append(line)
            if diagnoses:
                result['admission_diagnosis'] = diagnoses

        # 出院诊断
        discharge_match = re.search(
            r'#?\s*出院诊断[：:\s]*\n([\s\S]*?)(?=\n#\s+[^\s]|\n后续|\Z)',
            markdown
        )
        if discharge_match:
            raw_diagnoses = discharge_match.group(1)
            diagnoses = []
            for line in raw_diagnoses.split('\n'):
                line = line.strip()
                if not line or line.startswith('#'):
                    continue
                line = re.sub(r'^[\d]+\s*[\.、\s]*', '', line)
                if line:
                    diagnoses.append(line)
            if diagnoses:
                result['discharge_diagnosis'] = diagnoses

        return result

    @staticmethod
    def extract_sections(markdown: str) -> dict:
        """Extract standard case sections."""
        sections = {}

        # 主诉
        chief_match = re.search(
            r'主诉[：:"\s]*([^。\n]+[。]?)',
            markdown
        )
        if chief_match:
            sections['chief_complaint'] = chief_match.group(1).strip()

        # 现病史
        illness_match = re.search(
            r'现病史[：:\s]*([\s\S]*?)(?=\n既往史|\n入院前|\n#)',
            markdown
        )
        if illness_match:
            sections['present_illness'] = illness_match.group(1).strip()

        # 既往史
        past_match = re.search(
            r'既往史[：:\s]*([\s\S]*?)(?=\n入院前|\n#|\n\n\d+\.|\Z)',
            markdown
        )
        if past_match:
            sections['past_history'] = past_match.group(1).strip()

        return sections


class LLMExtractor:
    """Extract structured fields using LLM."""

    EXTRACT_PROMPT = """你是一个医学病例信息提取专家。请从以下病例内容中提取关键信息用于临床教学。

请以 JSON 格式返回以下字段（如果无法提取则返回 null）：
{{
    "chief_complaint": "主诉（一句话概括主要症状和持续时间）",
    "diseases": ["诊断1", "诊断2"],
    "key_treatments": ["关键治疗措施1", "关键治疗措施2"],
    "key_findings": "关键临床发现（重要的检查结果、诊断依据，100字以内）",
    "learning_points": "学习要点（这个病例的核心教学价值，100字以内）",
    "diagnostic_basis": "诊断依据的简述",
    "complications": ["并发症1"],
    "summary": "病例摘要（100字以内）"
}}

病例内容：
---
{content}
---

请直接返回 JSON，不要添加任何其他内容。"""

    @staticmethod
    def extract_fields_sync(
        content: str,
        api_key: str,
        api_base: str = "https://api.openai.com/v1",
        model: str = "gpt-4o-mini"
    ) -> dict:
        """Synchronous version: Call LLM to extract structured fields from case content."""
        # Truncate content if too long
        max_chars = 8000
        if len(content) > max_chars:
            content = content[:max_chars] + "\n...（内容已截断）"

        prompt = LLMExtractor.EXTRACT_PROMPT.format(content=content)

        try:
            response = requests.post(
                f"{api_base}/chat/completions",
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json"
                },
                json={
                    "model": model,
                    "messages": [
                        {"role": "system", "content": "你是一个医学信息提取专家，只返回有效的JSON。"},
                        {"role": "user", "content": prompt}
                    ],
                    "temperature": 0.3,
                    "max_tokens": 1000
                },
                timeout=60,
                verify=False
            )

            if response.status_code != 200:
                raise Exception(f"LLM API error: {response.status_code} - {response.text[:200]}")

            result = response.json()
            resp_content = result["choices"][0]["message"]["content"]

            # Parse JSON response
            if "```json" in resp_content:
                resp_content = resp_content.split("```json")[1].split("```")[0]
            elif "```" in resp_content:
                resp_content = resp_content.split("```")[1].split("```")[0]

            # 清理可能导致解析失败的问题
            resp_content = resp_content.strip()

            # 尝试找到JSON对象
            json_match = re.search(r'\{[\s\S]*\}', resp_content)
            if json_match:
                resp_content = json_match.group(0)

            try:
                return json.loads(resp_content)
            except json.JSONDecodeError as e:
                print(f"[LLM] JSON parse error: {e}")
                print(f"[LLM] Content preview: {resp_content[:200]}")
                # 返回默认结构
                return {
                    "chief_complaint": None,
                    "diseases": [],
                    "key_treatments": [],
                    "diagnostic_basis": None,
                    "key_findings": None,
                    "learning_points": None,
                    "complications": [],
                    "summary": "LLM提取失败，请手动查看原始内容"
                }
        except Exception as e:
            print(f"[LLM] Error: {e}")
            import traceback
            traceback.print_exc()
            return {
                "chief_complaint": None,
                "diseases": [],
                "key_treatments": [],
                "diagnostic_basis": None,
                "key_findings": None,
                "learning_points": None,
                "complications": [],
                "summary": f"LLM提取失败: {str(e)}"
            }

    @staticmethod
    async def extract_fields(
        content: str,
        api_key: str,
        api_base: str = "https://api.openai.com/v1",
        model: str = "gpt-4o-mini"
    ) -> dict:
        """Call LLM to extract structured fields from case content. Uses sync implementation."""
        return LLMExtractor.extract_fields_sync(content, api_key, api_base, model)


class MinerUService:
    """Service for parsing PDFs using MinerU API.

    使用 MinerU 精准解析 API（需要 Token）：
    1. 调用 /api/v4/file-urls/batch 获取上传URL
    2. PUT 上传文件到 OSS
    3. 轮询 /api/v4/extract-results/batch/{batch_id} 获取结果
    4. 下载 zip 包提取 markdown
    """

    BASE_URL = "https://mineru.net/api/v4"

    @staticmethod
    async def parse_pdf(
        file_content: bytes,
        api_key: str,
        filename: str = "document.pdf"
    ) -> str:
        """
        Parse PDF using MinerU API and return markdown content.

        Args:
            file_content: Binary content of the PDF
            api_key: MinerU API key (JWT token)
            filename: Original filename

        Returns:
            Parsed markdown content
        """
        print(f"[MinerU] Starting PDF parsing, file: {filename}, size: {len(file_content) / 1024 / 1024:.2f}MB")

        async with httpx.AsyncClient(timeout=600.0) as client:
            # Step 1: 获取上传URL
            print(f"[MinerU] Step 1: Getting upload URL...")
            headers = {
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json"
            }

            response = await client.post(
                f"{MinerUService.BASE_URL}/file-urls/batch",
                headers=headers,
                json={
                    "files": [{"name": filename}],
                    "model_version": "vlm"  # 使用VLM模型，精度更高
                }
            )

            if response.status_code != 200:
                error_text = response.text[:500]
                print(f"[MinerU] Failed to get upload URL: {response.status_code} - {error_text}")
                raise Exception(f"MinerU 获取上传URL失败: {response.status_code}")

            result = response.json()
            if result.get("code") != 0:
                raise Exception(f"MinerU API error: {result.get('msg', 'Unknown error')}")

            batch_id = result["data"]["batch_id"]
            upload_url = result["data"]["file_urls"][0]
            print(f"[MinerU] Got batch_id: {batch_id}")

            # Step 2: 上传文件
            print(f"[MinerU] Step 2: Uploading file...")
            upload_response = await client.put(upload_url, content=file_content)

            if upload_response.status_code not in (200, 201):
                raise Exception(f"MinerU 文件上传失败: {upload_response.status_code}")

            print(f"[MinerU] File uploaded successfully")

            # Step 3: 轮询等待结果
            print(f"[MinerU] Step 3: Polling for results...")
            max_wait = 600  # 10 minutes max
            interval = 5
            elapsed = 0

            while elapsed < max_wait:
                await asyncio.sleep(interval)
                elapsed += interval

                status_response = await client.get(
                    f"{MinerUService.BASE_URL}/extract-results/batch/{batch_id}",
                    headers=headers
                )

                if status_response.status_code != 200:
                    print(f"[MinerU] Status check failed: {status_response.status_code}")
                    continue

                status_result = status_response.json()

                if status_result.get("code") != 0:
                    print(f"[MinerU] Status error: {status_result.get('msg')}")
                    continue

                extract_results = status_result.get("data", {}).get("extract_result", [])
                if not extract_results:
                    print(f"[MinerU] [{elapsed}s] Waiting for processing...")
                    continue

                file_result = extract_results[0]
                state = file_result.get("state")

                print(f"[MinerU] [{elapsed}s] State: {state}")

                if state == "done":
                    zip_url = file_result.get("full_zip_url")
                    if not zip_url:
                        raise Exception("MinerU 返回结果中没有下载链接")

                    # Step 4: 下载zip并提取markdown
                    print(f"[MinerU] Step 4: Downloading result zip...")
                    return await MinerUService._download_and_extract_markdown(client, zip_url)

                elif state == "failed":
                    err_msg = file_result.get("err_msg", "Unknown error")
                    raise Exception(f"MinerU 解析失败: {err_msg}")

                elif state in ("waiting-file", "pending", "running", "converting"):
                    continue

            raise Exception(f"MinerU 解析超时（{max_wait}秒）")

    @staticmethod
    async def _download_and_extract_markdown(client: httpx.AsyncClient, zip_url: str) -> str:
        """Download zip file and extract markdown content."""
        import zipfile
        import io
        import os
        import hashlib

        print(f"[MinerU] Downloading from: {zip_url}")

        response = await client.get(zip_url)
        if response.status_code != 200:
            raise Exception(f"下载结果失败: {response.status_code}")

        # Extract zip in memory
        zip_buffer = io.BytesIO(response.content)

        with zipfile.ZipFile(zip_buffer, 'r') as zf:
            all_files = zf.namelist()
            print(f"[MinerU] Files in zip: {len(all_files)} files")
            print(f"[MinerU] Sample files: {all_files[:10]}")

            # Find markdown file (usually named full.md)
            md_files = [f for f in all_files if f.endswith('.md')]
            if not md_files:
                raise Exception("Zip中没有找到markdown文件")

            # Read the main markdown file
            md_file = None
            for f in md_files:
                if 'full' in f.lower():
                    md_file = f
                    break
            if not md_file:
                md_file = md_files[0]

            content = zf.read(md_file).decode('utf-8')
            print(f"[MinerU] Extracted {md_file}, length: {len(content)}")

            # 创建图片存储目录
            static_dir = "/root/Project/fuwai-rag/backend/static/images"
            os.makedirs(static_dir, exist_ok=True)

            # 查找所有图片引用（相对路径和绝对路径都处理）
            # 格式1: ![alt](images/xxx.jpg) - 相对路径，图片在zip中
            # 格式2: ![alt](https://...) - 绝对URL，需要下载
            relative_images = re.findall(r'!\[([^\]]*)\]\(images/([^)]+)\)', content)
            absolute_images = re.findall(r'!\[([^\]]*)\]\((https?://[^)]+)\)', content)

            print(f"[MinerU] Found {len(relative_images)} relative images, {len(absolute_images)} absolute images")

            # 处理相对路径图片（从zip中提取）
            for alt, img_name in relative_images:
                try:
                    # 图片在zip中的路径
                    img_path = f"images/{img_name}"
                    if img_path in all_files:
                        # 保存到本地
                        filename = hashlib.md5(img_name.encode()).hexdigest()[:16] + '.' + img_name.split('.')[-1]
                        local_path = os.path.join(static_dir, filename)

                        if not os.path.exists(local_path):
                            img_data = zf.read(img_path)
                            with open(local_path, 'wb') as f:
                                f.write(img_data)
                            print(f"[MinerU] Extracted from zip: {img_name} -> {filename}")

                        # 替换markdown中的路径
                        old_ref = f'![{alt}](images/{img_name})'
                        new_ref = f'![{alt}](/static/images/{filename})'
                        content = content.replace(old_ref, new_ref)
                except Exception as e:
                    print(f"[MinerU] Error extracting {img_name}: {e}")

            # 处理绝对URL图片（下载到本地）
            for alt, img_url in absolute_images:
                try:
                    ext = img_url.split('.')[-1].lower()
                    if ext not in ('jpg', 'jpeg', 'png', 'gif', 'webp'):
                        ext = 'jpg'
                    filename = hashlib.md5(img_url.encode()).hexdigest()[:16] + '.' + ext
                    local_path = os.path.join(static_dir, filename)

                    if not os.path.exists(local_path):
                        print(f"[MinerU] Downloading: {img_url[:60]}...")
                        img_response = await client.get(img_url, timeout=30.0)
                        if img_response.status_code == 200:
                            with open(local_path, 'wb') as f:
                                f.write(img_response.content)
                            print(f"[MinerU] Downloaded -> {filename}")
                        else:
                            print(f"[MinerU] Download failed: {img_response.status_code}")
                            continue

                    # 替换URL
                    old_ref = f'![{alt}]({img_url})'
                    new_ref = f'![{alt}](/static/images/{filename})'
                    content = content.replace(old_ref, new_ref)
                except Exception as e:
                    print(f"[MinerU] Error downloading {img_url[:40]}: {e}")

            print(f"[MinerU] Final content length: {len(content)}")
            return content
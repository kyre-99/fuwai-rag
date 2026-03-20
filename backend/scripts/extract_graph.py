"""
Extract knowledge graph from clinical case sections using dictionary NER and
sentence-level co-occurrence relationship extraction.
"""
import sys
import os
import re
from collections import defaultdict

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from app.database import SessionLocal
from app.models.case import CaseSection
from app.models.knowledge_graph import GraphEntity, GraphRelationship, EntityCaseMention

# ---------------------------------------------------------------------------
# Entity dictionary
# ---------------------------------------------------------------------------
ENTITY_DICT = {
    "Disease": [
        "心房颤动", "心肌梗死", "急性心肌梗死", "心力衰竭", "心源性休克", "高血压", "糖尿病",
        "冠心病", "冠状动脉粥样硬化", "心绞痛", "不稳定型心绞痛", "稳定型心绞痛",
        "心律失常", "室性心动过速", "心室颤动", "房室传导阻滞", "窦性心动过缓",
        "心脏骤停", "心肺复苏", "主动脉夹层", "主动脉瓣狭窄", "二尖瓣关闭不全",
        "肺栓塞", "深静脉血栓", "脑梗死", "缺血性脑卒中", "出血性脑卒中",
        "慢性肾功能不全", "肾功能衰竭", "高脂血症", "低白蛋白血症",
        "心包积液", "心肌炎", "扩张型心肌病", "肥厚型心肌病",
        "右心功能不全", "左心功能不全", "心功能不全",
    ],
    "Symptom": [
        "胸痛", "胸闷", "气促", "心悸", "呼吸困难", "头晕", "水肿", "下肢水肿",
        "咳嗽", "咳痰", "发热", "恶心", "呕吐", "大汗", "晕厥", "意识丧失",
        "血压升高", "血压下降", "心率加快", "心率减慢", "心率不齐",
        "ST段抬高", "ST段压低", "T波倒置", "Q波", "束支传导阻滞",
    ],
    "Medication": [
        "阿司匹林", "替格瑞洛", "氯吡格雷", "华法林", "利伐沙班", "达比加群",
        "肝素", "低分子肝素", "依诺肝素",
        "胺碘酮", "利多卡因", "美托洛尔", "比索洛尔", "卡维地洛",
        "硝酸甘油", "硝普钠", "多巴胺", "多巴酚丁胺", "去甲肾上腺素", "肾上腺素",
        "呋塞米", "螺内酯", "托拉塞米",
        "阿托伐他汀", "瑞舒伐他汀", "普伐他汀",
        "卡托普利", "依那普利", "雷米普利", "沙库巴曲缬沙坦",
        "地高辛", "西地兰", "米力农",
        "阿替普酶", "瑞替普酶", "尿激酶",
        "替罗非班", "依替巴肽",
        "氨氯地平", "硝苯地平", "地尔硫卓",
    ],
    "Treatment": [
        "溶栓", "PCI", "经皮冠状动脉介入治疗", "冠状动脉旁路移植术", "CABG",
        "ECMO", "体外膜肺氧合", "IABP", "主动脉内球囊反搏",
        "抗凝治疗", "抗血小板治疗", "双联抗血板治疗",
        "心肺复苏", "电除颤", "电复律", "临时起搏",
        "冠状动脉造影", "支架置入", "球囊扩张",
        "心脏手术", "二尖瓣修复", "主动脉瓣置换",
        "射频消融", "导管消融",
        "连续性肾脏替代治疗", "CRRT", "血液透析",
        "机械通气", "无创通气", "气管插管",
        "心脏移植", "左室辅助装置",
    ],
    "Diagnostic_Test": [
        "心电图", "动态心电图", "Holter",
        "冠状动脉造影", "冠脉造影",
        "超声心动图", "心脏超声", "经食道超声",
        "肌钙蛋白", "肌钙蛋白I", "肌钙蛋白T", "高敏肌钙蛋白",
        "BNP", "NT-pro BNP", "NT-proBNP",
        "D二聚体", "凝血功能", "INR", "APTT",
        "血常规", "血生化", "肾功能", "肝功能",
        "CT", "冠状动脉CT", "CTA", "MRI",
        "胸片", "胸部X线", "血气分析",
        "Swan-Ganz导管", "肺毛细血管楔压",
    ],
    "Risk_Factor": [
        "吸烟", "高血压", "糖尿病", "高脂血症", "肥胖",
        "家族史", "冠心病家族史", "年龄", "男性", "绝经",
        "久坐", "缺乏运动", "饮酒", "酗酒",
    ],
    "Procedure": [
        "心脏导管检查", "右心导管", "左心导管",
        "血管成形术", "支架植入术",
        "心包穿刺", "胸腔穿刺", "腹腔穿刺",
        "中心静脉置管", "深静脉穿刺",
    ],
}

# Flatten for lookup
ALL_ENTITIES = {}
for etype, names in ENTITY_DICT.items():
    for name in names:
        ALL_ENTITIES[name] = etype

# Relationship keyword rules (in order of priority)
REL_RULES = [
    (r"风险|危险|易患|高危", "RISK_FACTOR_FOR"),
    (r"治疗|用药|给予|予以|予|应用|使用", "TREATED_BY"),
    (r"诊断|检查|提示|发现|确诊", "DIAGNOSED_BY"),
    (r"并发|继发|导致|引起|造成", "COMPLICATION_OF"),
]


def determine_relationship(sentence: str, e1_type: str, e2_type: str) -> str:
    for pattern, rel_type in REL_RULES:
        if re.search(pattern, sentence):
            return rel_type
    return "ASSOCIATED_WITH"


def extract_graph():
    db = SessionLocal()
    try:
        sections = db.query(CaseSection).filter(
            CaseSection.content.isnot(None),
            CaseSection.section_type != "full_case",
        ).all()

        print(f"Processing {len(sections)} sections for NER and relationship extraction...")

        # Phase 1: Count entity mentions across all sections
        entity_mentions: dict = defaultdict(int)  # name → total count
        section_entity_mentions: dict = defaultdict(lambda: defaultdict(int))  # section_id → {name: count}

        for sec in sections:
            text = sec.content
            for name, etype in ALL_ENTITIES.items():
                count = text.count(name)
                if count > 0:
                    entity_mentions[name] += count
                    section_entity_mentions[str(sec.id)][name] += count

        print(f"Found {len(entity_mentions)} distinct entities mentioned.")

        # Phase 2: Upsert entities
        entity_db_map = {}  # name → GraphEntity
        for name, count in entity_mentions.items():
            etype = ALL_ENTITIES[name]
            existing = db.query(GraphEntity).filter(GraphEntity.name == name).first()
            if existing:
                existing.mention_count = count
                entity_db_map[name] = existing
            else:
                e = GraphEntity(name=name, entity_type=etype, mention_count=count)
                db.add(e)
                db.flush()
                entity_db_map[name] = e

        db.flush()
        print(f"Upserted {len(entity_db_map)} entities.")

        # Phase 3: Relationship extraction via sentence-level co-occurrence
        rel_weights: dict = defaultdict(lambda: defaultdict(float))
        rel_evidence: dict = defaultdict(lambda: defaultdict(str))

        for sec in sections:
            text = sec.content
            sentences = re.split(r'[。；\n]', text)
            for sent in sentences:
                if len(sent) < 5:
                    continue
                # Find entities in this sentence
                ents_in_sent = [n for n in entity_db_map if n in sent]
                if len(ents_in_sent) < 2:
                    continue
                # Generate pairs
                for i, e1 in enumerate(ents_in_sent):
                    for e2 in ents_in_sent[i+1:]:
                        if e1 == e2:
                            continue
                        e1_type = ALL_ENTITIES[e1]
                        e2_type = ALL_ENTITIES[e2]
                        rel = determine_relationship(sent, e1_type, e2_type)
                        key = (e1, e2)
                        rel_weights[key][rel] += 1.0
                        if not rel_evidence[key].get(rel):
                            rel_evidence[key][rel] = sent[:200]

        # Phase 4: Upsert relationships (filter weight < 2)
        rel_count = 0
        for (e1_name, e2_name), rel_map in rel_weights.items():
            for rel_type, weight in rel_map.items():
                if weight < 2:
                    continue
                e1 = entity_db_map.get(e1_name)
                e2 = entity_db_map.get(e2_name)
                if not e1 or not e2:
                    continue
                existing = db.query(GraphRelationship).filter(
                    GraphRelationship.source_id == e1.id,
                    GraphRelationship.target_id == e2.id,
                    GraphRelationship.rel_type == rel_type,
                ).first()
                evidence = rel_evidence[(e1_name, e2_name)].get(rel_type, "")
                if existing:
                    existing.weight = weight
                    existing.evidence_text = evidence
                else:
                    r = GraphRelationship(
                        source_id=e1.id,
                        target_id=e2.id,
                        rel_type=rel_type,
                        weight=weight,
                        evidence_text=evidence,
                    )
                    db.add(r)
                    rel_count += 1

        db.flush()
        print(f"Added {rel_count} new relationships.")

        # Phase 5: Link entities to sections
        mention_count_saved = 0
        for sec_id_str, name_counts in section_entity_mentions.items():
            for name, cnt in name_counts.items():
                entity = entity_db_map.get(name)
                if not entity:
                    continue
                existing = db.query(EntityCaseMention).filter(
                    EntityCaseMention.entity_id == entity.id,
                    EntityCaseMention.section_id == sec_id_str,
                ).first()
                if existing:
                    existing.mention_count = cnt
                else:
                    m = EntityCaseMention(
                        entity_id=entity.id,
                        section_id=sec_id_str,
                        mention_count=cnt,
                    )
                    db.add(m)
                    mention_count_saved += 1

        db.commit()
        print(f"Saved {mention_count_saved} entity-section mentions.")
        print("Knowledge graph extraction complete.")
    except Exception as e:
        db.rollback()
        print(f"ERROR: {e}")
        import traceback
        traceback.print_exc()
        raise
    finally:
        db.close()


if __name__ == "__main__":
    extract_graph()

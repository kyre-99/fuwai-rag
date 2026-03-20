import { GoogleGenAI } from "@google/genai";

const API_KEY = process.env.GEMINI_API_KEY || "";

export const genAI = new GoogleGenAI({ apiKey: API_KEY });

export const getGeminiResponse = async (prompt: string, history: any[] = []) => {
  try {
    const chat = genAI.chats.create({
      model: "gemini-3.1-pro-preview",
      config: {
        systemInstruction: "您是 Clinical Atelier AI 的临床 AI 助手。请提供精确、循证的医学分析。尽可能引用来源。使用专业、临床的语气。请始终使用中文回答用户的问题。"
      },
      history: history,
    });

    const result = await chat.sendMessage({ message: prompt });
    return result.text;
  } catch (error) {
    console.error("Gemini API Error:", error);
    return "抱歉，处理您的请求时遇到错误。请重试或联系技术支持。";
  }
};

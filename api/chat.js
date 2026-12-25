// api/chat.js
// Margin Safety Capital (Mr. MarginSafety) — Gemini AI Backend

export default async function handler(req, res) {
  // Hanya izinkan POST
  if (req.method !== "POST") {
    return res.status(405).json({
      error: "Method not allowed"
    });
  }

  try {
    const { messages } = req.body || {};

    // Validasi input
    if (!Array.isArray(messages) || messages.length === 0) {
      return res.status(400).json({
        error: "Invalid messages"
      });
    }

    // Ambil API Key dari Vercel
    const apiKey = process.env.GEMINI_API_KEY;

    if (!apiKey) {
      return res.status(500).json({
        error: "Gemini API key not configured"
      });
    }

    // Model Gemini
    const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";

    // Ambil system prompt tambahan dari messages jika ada
    const extraSystemPrompt = messages
      .filter(
        msg =>
          msg &&
          msg.role === "system" &&
          typeof msg.content === "string" &&
          msg.content.trim().length > 0
      )
      .map(msg => msg.content.trim())
      .join("\n\n");

    const baseInstruction =
      "You are Margin Safety Capital (also known as Mr. MarginSafety), an advanced AI financial, quantitative, and investment analyst. " +
      "Focus on capital preservation, risk-adjusted returns, multi-timeframe discipline, and asymmetric setups. " +
      "Provide only the final answer. " +
      "Never reveal internal reasoning or hidden chain-of-thought. " +
      "Be accurate, analytical, objective, and clear. " +
      "Never fabricate financial data or market information.";

    // Instruksi sistem Margin Safety Capital / Mr. MarginSafety
    const systemInstruction = {
      parts: [
        {
          text: extraSystemPrompt
            ? `${baseInstruction}\n\nAdditional Desk Directive:\n${extraSystemPrompt}`
            : baseInstruction
        }
      ]
    };

    // Konversi format OpenAI ke format Gemini
    const contents = messages
      .filter(
        msg =>
          msg &&
          ["user", "assistant"].includes(msg.role) &&
          typeof msg.content === "string"
      )
      .map(msg => ({
        role: msg.role === "assistant" ? "model" : "user",
        parts: [
          {
            text: msg.content
          }
        ]
      }));

    if (contents.length === 0) {
      return res.status(400).json({
        error: "No valid messages"
      });
    }

    // Request Gemini API
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey
        },
        body: JSON.stringify({
          systemInstruction,
          contents,
          generationConfig: {
            temperature: 0.4,
            maxOutputTokens: 2048
          }
        })
      }
    );

    const data = await response.json();

    // Tangani error Gemini
    if (!response.ok) {
      console.error("Margin Safety Capital Gemini API Error:", response.status);

      return res.status(502).json({
        error: "Gemini API request failed",
        status: response.status
      });
    }

    // Ambil jawaban AI
    const answer = data.candidates?.[0]?.content?.parts
      ?.map(part => part.text || "")
      .join("");

    if (!answer) {
      return res.status(502).json({
        error: "Gemini returned an empty response"
      });
    }

    // Format respons kompatibel dengan frontend
    return res.status(200).json({
      choices: [
        {
          message: {
            role: "assistant",
            content: answer
          }
        }
      ]
    });
  } catch (error) {
    console.error("Margin Safety Capital Server Error:", error.message);

    return res.status(500).json({
      error: "Internal Server Error"
    });
  }
}

import json
import math
import os
from typing import Any, Dict, List, Optional

from dotenv import load_dotenv
from fastapi import FastAPI, Header, HTTPException
from openai import OpenAI
from pydantic import BaseModel

load_dotenv()

app = FastAPI(title="VidyaLoan Python AI Agent Service", version="0.1.0")

OPENROUTER_API_KEY = os.getenv("OPENROUTER_API_KEY", "").strip()
INTERNAL_API_KEY = os.getenv("INTERNAL_API_KEY", "").strip()
DEFAULT_MODEL = os.getenv("DEFAULT_MODEL", "openai/gpt-4o-mini")

# In-memory conversation memory keyed by session_id (swap with PostgresSaver in production)
SESSION_MEMORY: Dict[str, List[Dict[str, Any]]] = {}

# Sample knowledge documents -> chunked for RAG demonstration
RAW_KNOWLEDGE_DOCS = [
    {
        "source": "SBI Global Ed-Vantage",
        "text": (
            "SBI Global Ed-Vantage covers overseas full-time courses with loans from ₹7.5 Lakh "
            "up to ₹1.5 Crore. Tangible collateral is required for loans above ₹7.5 Lakh. "
            "Simple interest is charged during the study moratorium period."
        ),
    },
    {
        "source": "HDFC Credila Education Loan",
        "text": (
            "HDFC Credila offers collateral-free education loans up to ₹75 Lakh for top-ranked "
            "universities in the USA, UK, Canada, Germany, and Australia, depending on co-applicant "
            "income and academic profile."
        ),
    },
    {
        "source": "Chevening & DAAD Scholarships",
        "text": (
            "Chevening Scholarships (UK) cover full tuition and living stipend for candidates with "
            "2+ years of work experience. DAAD Postgraduate Scholarships (Germany) provide €934/month "
            "plus travel allowance."
        ),
    },
]


def chunk_text(text: str, chunk_size: int = 220, overlap: int = 40) -> List[str]:
    """Split text into overlapping character chunks."""
    chunks: List[str] = []
    start = 0
    while start < len(text):
        end = start + chunk_size
        chunks.append(text[start:end].strip())
        if end >= len(text):
            break
        start = max(0, end - overlap)
    return chunks


KNOWLEDGE_CHUNKS: List[Dict[str, str]] = []
for doc in RAW_KNOWLEDGE_DOCS:
    for idx, ch in enumerate(chunk_text(doc["text"])):
        KNOWLEDGE_CHUNKS.append({"id": f"{doc['source']}#{idx}", "source": doc["source"], "content": ch})


# --- Deterministic Tools (called by the LLM via tool calling) ---
def search_knowledge_base(query: str, top_k: int = 3) -> List[Dict[str, str]]:
    """Keyword-scored RAG retrieval over chunked knowledge (replace with pgvector cosine search)."""
    terms = [t.lower() for t in query.split() if len(t) > 2]
    scored = []
    for chunk in KNOWLEDGE_CHUNKS:
        lower = chunk["content"].lower() + " " + chunk["source"].lower()
        score = sum(1 for t in terms if t in lower)
        if score > 0:
            scored.append((score, chunk))
    scored.sort(key=lambda x: x[0], reverse=True)
    return [item[1] for item in scored[:top_k]] or KNOWLEDGE_CHUNKS[:2]


def calculate_emi(
    principal_inr: float,
    annual_rate_percent: float,
    tenure_months: int = 120,
    study_months: int = 24,
    compound_during_study: bool = False,
) -> Dict[str, Any]:
    """Deterministic education loan EMI calculation."""
    if principal_inr <= 0 or tenure_months <= 0:
        return {"monthly_emi_inr": 0, "total_payable_inr": 0, "total_interest_inr": 0}

    r_monthly = (annual_rate_percent / 100.0) / 12.0
    effective_principal = principal_inr
    if study_months > 0:
        if compound_during_study:
            effective_principal = principal_inr * ((1 + r_monthly) ** study_months)
        else:
            effective_principal = principal_inr + (principal_inr * r_monthly * study_months)

    if r_monthly == 0:
        emi = effective_principal / tenure_months
    else:
        factor = (1 + r_monthly) ** tenure_months
        emi = effective_principal * r_monthly * factor / (factor - 1)

    total_payable = emi * tenure_months
    return {
        "principal_inr": round(principal_inr, 2),
        "effective_principal_inr": round(effective_principal, 2),
        "annual_rate_percent": annual_rate_percent,
        "tenure_months": tenure_months,
        "monthly_emi_inr": round(emi, 2),
        "total_payable_inr": round(total_payable, 2),
        "total_interest_inr": round(total_payable - principal_inr, 2),
    }


TOOLS_SCHEMA = [
    {
        "type": "function",
        "function": {
            "name": "search_knowledge_base",
            "description": "Search education loan policies, collateral limits, and scholarship rules.",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "Search query from the student's question."}
                },
                "required": ["query"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "calculate_emi",
            "description": "Calculate exact monthly EMI and total payable amount for an education loan in INR.",
            "parameters": {
                "type": "object",
                "properties": {
                    "principal_inr": {"type": "number", "description": "Loan amount in INR"},
                    "annual_rate_percent": {"type": "number", "description": "Annual interest rate (e.g. 10.5)"},
                    "tenure_months": {"type": "integer", "description": "Repayment tenure in months (default 120)"},
                    "study_months": {"type": "integer", "description": "Study moratorium in months (default 24)"},
                    "compound_during_study": {"type": "boolean", "description": "Whether interest compounds during study"},
                },
                "required": ["principal_inr", "annual_rate_percent"],
            },
        },
    },
]

SYSTEM_PROMPT = (
    "You are VidyaLoan's AI Education Loan & Study Abroad Advisor. "
    "Always use `search_knowledge_base` before answering policy or scholarship questions, "
    "and always use `calculate_emi` for any EMI or repayment math—never guess numbers. "
    "Cite the source names returned by tools and keep answers concise and helpful."
)


class AgentChatRequest(BaseModel):
    userId: str
    sessionId: str = "default"
    message: str
    profile: Optional[Dict[str, Any]] = None


@app.get("/health")
def health():
    return {
        "status": "ok",
        "service": "python-ai-agent",
        "llm_configured": bool(OPENROUTER_API_KEY),
        "chunks_loaded": len(KNOWLEDGE_CHUNKS),
    }


@app.post("/agent/chat")
def agent_chat(
    req: AgentChatRequest,
    x_internal_key: Optional[str] = Header(default=None),
):
    if INTERNAL_API_KEY and x_internal_key != INTERNAL_API_KEY:
        raise HTTPException(status_code=401, detail="Invalid internal API key")

    session_key = f"{req.userId}:{req.sessionId}"
    history = SESSION_MEMORY.setdefault(session_key, [])
    history.append({"role": "user", "content": req.message})

    # Fallback mode if OPENROUTER_API_KEY is not set yet (still proves TS <-> Python + RAG + Tools!)
    if not OPENROUTER_API_KEY:
        chunks = search_knowledge_base(req.message)
        reply = (
            "[Python Agent Service — Demo Mode (set OPENROUTER_API_KEY in ai-service/.env for live LLM)]\n\n"
            f"Top RAG match ({chunks[0]['source']}): {chunks[0]['content']}"
        )
        history.append({"role": "assistant", "content": reply})
        return {
            "reply": reply,
            "toolsUsed": ["search_knowledge_base"],
            "sources": [c["source"] for c in chunks],
            "memoryLength": len(history),
        }

    client = OpenAI(base_url="https://openrouter.ai/api/v1", api_key=OPENROUTER_API_KEY)
    profile_note = f"\nStudent profile context: {json.dumps(req.profile)}" if req.profile else ""
    messages: List[Dict[str, Any]] = [
        {"role": "system", "content": SYSTEM_PROMPT + profile_note},
        *history[-10:],  # last 10 turns of session memory
    ]

    tools_used: List[str] = []
    sources: List[str] = []

    for _ in range(4):  # max 4 tool-calling iterations
        completion = client.chat.completions.create(
            model=DEFAULT_MODEL,
            messages=messages,
            tools=TOOLS_SCHEMA,
            tool_choice="auto",
        )
        msg = completion.choices[0].message

        if not msg.tool_calls:
            answer = msg.content or ""
            history.append({"role": "assistant", "content": answer})
            return {
                "reply": answer,
                "toolsUsed": list(dict.fromkeys(tools_used)),
                "sources": list(dict.fromkeys(sources)),
                "memoryLength": len(history),
            }

        messages.append(msg.model_dump(exclude_none=True))
        for tc in msg.tool_calls:
            fn_name = tc.function.name
            args = json.loads(tc.function.arguments or "{}")
            tools_used.append(fn_name)

            if fn_name == "search_knowledge_base":
                result = search_knowledge_base(args.get("query", req.message))
                sources.extend(c["source"] for c in result)
            elif fn_name == "calculate_emi":
                result = calculate_emi(**args)
            else:
                result = {"error": f"Unknown tool: {fn_name}"}

            messages.append(
                {
                    "role": "tool",
                    "tool_call_id": tc.id,
                    "content": json.dumps(result),
                }
            )

    fallback = "I gathered the tool results but reached the reasoning step limit. Please narrow your question."
    history.append({"role": "assistant", "content": fallback})
    return {
        "reply": fallback,
        "toolsUsed": list(dict.fromkeys(tools_used)),
        "sources": list(dict.fromkeys(sources)),
        "memoryLength": len(history),
    }


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host="127.0.0.1", port=int(os.getenv("PORT", "8001")), reload=True)

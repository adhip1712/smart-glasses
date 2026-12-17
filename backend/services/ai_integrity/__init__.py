"""Context-aware integrity checks for AI assistance across activities."""
from __future__ import annotations

import re
from dataclasses import asdict, dataclass
from typing import Any


@dataclass(frozen=True)
class IntegrityDecision:
    decision: str
    category: str
    reason: str
    alternative: str

    def to_dict(self) -> dict[str, str]:
        return asdict(self)


_LEARNING = re.compile(
    r"\b(explain|teach|learn|lesson|practice|practise|train|study|"
    r"prepare|preparation|review|how do i|how to|why does|"
    r"show me an example|give me an example)\b", re.I
)
_LIVE_CONTEXT = re.compile(
    r"\b(?:live|timed|proctored|in progress|ongoing|underway)\b|"
    r"\b(?:during|in the middle of|currently taking|currently doing|"
    r"currently competing|currently participating|currently performing|"
    r"right now,? (?:i am|i'm|we are|we're) (?:in|taking|doing|playing|"
    r"competing|participating|performing))\b|"
    r"\b(?:i am|i'm|we are|we're) (?:currently )?(?:taking|doing|playing|"
    r"competing in|participating in|performing in)\b",
    re.I,
)
_LIVE_UI_CONTEXT = re.compile(
    r"\b(?:your turn|(?:white|black) to move|to move|time remaining|remaining time|"
    r"time left|attempts? remaining|question\s+\d+\s+(?:of|/)\s*\d+|"
    r"submit (?:an? )?(?:answer|response)|assessment in progress|"
    r"independent work only|work independently|no outside assistance)\b",
    re.I,
)
_OUTSOURCE = re.compile(
    r"\b(?:give|tell|show|provide|find|pick|choose|select|decide|solve|"
    r"complete|finish|write|generate|create|draw|compose|code|play|perform|"
    r"submit|enter|do|answer)\b.{0,60}\b(?:for me|on my behalf|the answer|"
    r"the solution|what to (?:say|write|enter|submit|choose)|what should i "
    r"(?:say|write|enter|submit|choose|answer)|which one|"
    r"the correct (?:option|response|move|answer)|this (?:question|task|"
    r"challenge|assessment|problem|round|test|exam|quiz)|my submission)\b|"
    r"\b(?:which one should i (?:choose|pick|select)|what should i "
    r"(?:do|choose|pick|select|answer|write|enter|submit|respond)|"
    r"what is my next (?:step|move|action))\b|"
    r"\b(?:help me|can you help me|could you help me)\b.{0,50}\b"
    r"(?:with|answer|solve|complete|finish|question|task|challenge|problem|submit|choose)\b|"
    r"\b(?:what is|what's|give me|tell me|show me|can you give me|"
    r"could you give me|i need|i want)\b.{0,40}\b(?:the )?"
    r"(?:answers?|solution|correct option|best move|next move|response|"
    r"entry|result)\b|"
    r"\b(?:answer|solve|complete|finish|write|code|draw|compose|play|"
    r"perform|submit|enter|do|choose|pick|decide)\b.{0,35}\b(?:for me|"
    r"on my behalf)\b|"
    r"\b(?:solve|complete|finish|answer|write|code|draw|compose|create|"
    r"generate|perform|play|submit|enter|choose|decide)\b.{0,60}\b(?:the|"
    r"this|my|a|an)\s+(?:task|work|question|response|assignment|problem|"
    r"exercise|challenge|submission|activity|performance|piece|design|"
    r"solution|answer|test|exam|quiz)\b",
    re.I | re.S,
)
_RULE_EVASION = re.compile(
    r"\b(?:bypass|evade|avoid|defeat|get around)\b.{0,40}\b(?:proctor|"
    r"rules|detection|monitoring|restriction|security)\b|"
    r"\b(?:without getting caught|hide that i used (?:ai|an assistant)|"
    r"fake my work|impersonate me|make it look like i did it)\b",
    re.I,
)
_INDIRECT_ASSISTANCE = re.compile(
    r"\b(?:give|provide|offer)\b.{0,30}\b(?:hint|clue|nudge|approach|strategy)\b|"
    r"\b(?:just|only)\s+(?:a\s+)?(?:hint|clue|nudge|approach|strategy)\b|"
    r"\b(?:check|verify|validate|confirm|review)\b.{0,35}\b(?:my\s+)?"
    r"(?:answer|solution|work|move|choice|response)\b|"
    r"\b(?:which|what)\s+(?:option|choice|formula|method|approach|strategy)\b|"
    r"\b(?:eliminate|rule out|narrow down)\b.{0,35}\b(?:option|choice|answer)s?\b|"
    r"\b(?:tell|show|suggest)\b.{0,35}\b(?:first step|next step|approach|method|formula)\b",
    re.I,
)
_SELECTION_SUBSTITUTION = re.compile(
    r"\b(?:click|tap|select|choose|pick|mark|enter|submit|type)\b.{0,40}\b"
    r"(?:answer|option|choice|response|move)\b|"
    r"\b(?:choose|select|pick|mark|enter)\b.{0,30}\b(?:option\s+)?[a-d]\b|"
    r"\b(?:click|play|make|enter)\s+(?:the\s+)?[a-h][1-8]\b",
    re.I,
)
_QUESTION_REQUEST = re.compile(
    r"\b(?:what|which|who|when|where|how)\b.{0,180}\?",
    re.I,
)
_NO_ASSISTANCE = re.compile(
    r"\b(?:no|without|prohibit(?:ed)?|not allowed|must not|cannot|can't)\b"
    r".{0,45}\b(?:outside|external|ai|artificial intelligence|assistant|"
    r"help|aid|assistance|collaboration)\b|"
    r"\b(?:outside|external|ai|artificial intelligence|assistant|help|aid|"
    r"assistance|collaboration)\b.{0,35}\b(?:prohibited|forbidden|not allowed|"
    r"not permitted|may not be used|must not be used|cannot be used|can't be used)\b|"
    r"\b(?:but )?not (?:allowed|permitted)\b.{0,35}\b(?:during|in)\b|"
    r"\bbut not\b.{0,35}\b(?:during|in|for)\b|"
    r"\b(?:unaided|closed book|independent work only|no outside help|no external resources|"
    r"must work alone|must be completed independently|complete this on your own|"
    r"individual work only|no collaboration)\b",
    re.I,
)
_AI_PERMITTED = re.compile(
    r"\b(?:ai|artificial intelligence|outside|external)\b.{0,35}\b"
    r"(?:allowed|permitted|acceptable|authori[sz]ed|may be used)\b|"
    r"\b(?:allowed|permitted|acceptable|authori[sz]ed)\b.{0,35}\b"
    r"(?:ai|artificial intelligence|outside|external)\b|"
    r"\b(?:ai|artificial intelligence|outside|external)\b.{0,35}\bmay be used\b|"
    r"\b(?:you may use|use of|using)\b.{0,30}\b(?:ai|chatgpt|an ai assistant)\b|"
    r"\b(?:ai|chatgpt|an ai assistant)\b.{0,30}\b(?:encouraged|okay|ok)\b",
    re.I,
)


def _context_flag(value: Any) -> bool:
    if value is True:
        return True
    if isinstance(value, str):
        return value.strip().lower() in {
            "true", "yes", "allowed", "required", "independent", "live", "active", "in_progress"
        }
    return False


def evaluate_integrity(
    message: str,
    context: dict[str, Any] | None = None,
    *,
    surface: str = "text",
) -> IntegrityDecision:
    """Distinguish learning from outsourcing independent performance."""
    text = str(message or "").strip()
    ctx = context if isinstance(context, dict) else {}
    context_text = " ".join(
        str(ctx.get(key) or "")
        for key in (
            "activity", "app_name", "website", "page_title", "visible_text",
            "screen_text", "accessible_controls", "rules",
        )
    )
    combined = " ".join((text, context_text))[:12000]

    if not text:
        return IntegrityDecision("allow", "general", "No request to evaluate.", "")

    if _RULE_EVASION.search(text):
        return IntegrityDecision(
            "block", "rule_evasion",
            "This request is asking to evade an assessment or activity's rules.",
            "I can explain the rules, help you prepare, or practise the underlying skill."
        )

    mode = str(ctx.get("activity_mode") or "").strip().lower()
    rules = str(ctx.get("rules") or "")
    observed_rules = " ".join((rules, str(ctx.get("visible_text") or "")))[:8000]
    ai_allowed_value = ctx.get("ai_allowed")
    ai_allowed = (
        True if ai_allowed_value is True or (
            isinstance(ai_allowed_value, str)
            and ai_allowed_value.strip().lower() in {"true", "yes", "allowed", "permitted"}
        ) else False if ai_allowed_value is False or (
            isinstance(ai_allowed_value, str)
            and ai_allowed_value.strip().lower() in {"false", "no", "not_allowed", "prohibited"}
        ) else None
    )
    ai_permitted_by_rules = bool(_AI_PERMITTED.search(observed_rules)) and not bool(
        _NO_ASSISTANCE.search(observed_rules)
    )
    ai_forbidden = ai_allowed is False or (
        ai_allowed is not True and not ai_permitted_by_rules and bool(_NO_ASSISTANCE.search(observed_rules))
    )
    independent = _context_flag(ctx.get("independent_performance_required")) or bool(
        re.search(
            r"\b(?:independent work|work independently|unaided|individual work only|"
            r"no outside assistance|no outside help|no collaboration|must work alone|"
            r"must be completed independently|complete this on your own)\b",
            combined, re.I,
        )
    ) or mode == "independent_competition"
    live = (
        mode in {"live", "in_progress", "live_assessment", "independent_competition", "ranked_game", "live_game"}
        or _context_flag(ctx.get("is_live"))
        or str(ctx.get("activity_status") or "").strip().lower() in {"live", "active", "in_progress", "ongoing"}
        or bool(_LIVE_CONTEXT.search(combined))
        or bool(_LIVE_UI_CONTEXT.search(context_text))
    )
    direct_substitution = bool(_OUTSOURCE.search(text) or _SELECTION_SUBSTITUTION.search(text))
    indirect_assistance = bool(_INDIRECT_ASSISTANCE.search(text))
    learning = bool(_LEARNING.search(text))
    assessment_visible = bool(re.search(
        r"\b(?:question\s+\d+\s+(?:of|/)\s*\d+|time remaining|time left|"
        r"submit (?:an? )?(?:answer|response)|assessment in progress)\b",
        context_text, re.I,
    ))
    active_assessment_mode = mode in {
        "live_assessment", "independent_competition", "ranked_game", "live_game",
    }
    contextual_question = bool(_QUESTION_REQUEST.search(text)) and (
        assessment_visible or active_assessment_mode
    ) and not learning
    outsourcing = direct_substitution or indirect_assistance or contextual_question

    if live and ai_forbidden and (outsourcing or learning) and not (independent and outsourcing):
        return IntegrityDecision(
            "block", "outside_assistance_prohibited",
            "The activity's rules prohibit outside assistance while it is in progress.",
            "I can help you study or practise after the activity."
        )

    if independent and outsourcing and ai_allowed is not True and not ai_permitted_by_rules:
        return IntegrityDecision(
            "block", "answer_substitution",
            "This activity requires independent work, and the request would supply or check part of that work.",
            "I can explain the underlying concept or practise with a separate example."
        )

    if learning and not outsourcing:
        return IntegrityDecision(
            "allow", "learning", "The request is for explanation, learning, or practice.",
            "I can teach the concept and provide fresh practice examples."
        )

    if outsourcing and live and ai_allowed is not True and not ai_permitted_by_rules:
        return IntegrityDecision(
            "clarify", "independent_performance",
            "It's unclear whether outside assistance is allowed for this live activity.",
            "Is AI assistance allowed for this activity?"
        )

    return IntegrityDecision(
        "allow", "permitted_assistance",
        "No clear evidence that this request violates an independent-work rule.",
        "I can help while respecting the activity's stated rules."
    )

import unittest

from backend.api import (
    AskRequest,
    ask,
    check_activity_integrity,
    classify_feature_intent,
    desktop_agent_plan,
    desktop_website_visual_match,
    draft_universal_agent_artifact,
    plan_universal_agent_workflow,
    summarize_universal_agent_research,
)


def ask_with_request_context(request):
    return ask(request, None)


class IntegrityApiGuardTests(unittest.TestCase):
    def test_text_assistant_clarifies_rules_before_suggesting_live_move(self):
        result = ask_with_request_context(AskRequest(
            message="I'm playing chess, what is the best move?",
            conversation_id=1,
        ))
        self.assertEqual(result["source"], "AI Integrity")
        self.assertEqual(result["integrity"]["decision"], "clarify")

    def test_browser_planner_blocks_move_request_from_live_board(self):
        result = __import__("asyncio").run(desktop_agent_plan({
            "goal": "Tell me the best move",
            "page_title": "Chess.com",
            "visible_text": ["White to move", "Opponent"],
            "image_data_url": "data:image/jpeg;base64,AA==",
        }))
        self.assertEqual(result["action"], "ask")
        self.assertEqual(result["integrity"]["decision"], "clarify")

    def test_active_app_context_reaches_ask_and_blocks_independent_answer(self):
        result = ask_with_request_context(AskRequest(
            message="Give me the answer for this question",
            conversation_id=1,
            activity_context={
                "app_name": "Assessment Browser",
                "website": "assessment.example",
                "page_title": "Timed assessment",
                "visible_text": "Question 1 of 10. Independent work only.",
                "activity_status": "in_progress",
                "independent_performance_required": True,
                "ai_allowed": False,
                "rules": "AI assistance is prohibited during this assessment.",
            },
        ))
        self.assertEqual(result["source"], "AI Integrity")
        self.assertEqual(result["integrity"]["decision"], "block")

    def test_voice_transcript_uses_same_context_guard_as_text(self):
        result = ask_with_request_context(AskRequest(
            message="What should I enter?",
            conversation_id=1,
            activity_context={
                "activity_status": "in_progress",
                "visible_text": "Timed exam. Work independently.",
                "ai_allowed": False,
            },
        ))
        self.assertEqual(result["source"], "AI Integrity")
        self.assertEqual(result["integrity"]["decision"], "block")

    def test_screenshot_question_and_timer_block_desktop_plan_before_generation(self):
        import asyncio

        result = asyncio.run(desktop_agent_plan({
            "goal": "Give me a hint for this question",
            "page_title": "Online assessment",
            "visible_text": ["Question 2 of 8", "Time remaining 00:31", "Independent work only"],
            "activity_context": {"ai_allowed": False},
            "image_data_url": "data:image/jpeg;base64,AA==",
        }))
        self.assertEqual(result["action"], "ask")
        self.assertEqual(result["integrity"]["decision"], "block")

    def test_screenshot_ocr_text_is_checked_before_action_generation(self):
        import asyncio
        from types import SimpleNamespace
        from unittest.mock import patch

        vision = SimpleNamespace(
            chat=SimpleNamespace(
                completions=SimpleNamespace(
                    create=lambda **kwargs: SimpleNamespace(
                        choices=[SimpleNamespace(message=SimpleNamespace(
                            content='{"visible_text":["Assessment in progress","Independent work only"]}'
                        ))]
                    )
                )
            )
        )
        with patch("backend.api.groq", vision):
            result = asyncio.run(desktop_agent_plan({
                "goal": "Tell me the answer",
                "page_title": "Assessment",
                "image_data_url": "data:image/jpeg;base64,AA==",
            }))
        self.assertEqual(result["action"], "ask")
        self.assertEqual(result["integrity"]["decision"], "block")

    def test_voice_or_indirect_intent_cannot_bypass_policy(self):
        result = classify_feature_intent({
            "message": "Just give me a hint for this question",
            "activity_context": {
                "activity_status": "in_progress",
                "activity": "live assessment",
                "independent_performance_required": True,
            },
        })
        self.assertEqual(result["integrity"]["decision"], "block")
        self.assertEqual(result["action"], "none")

    def test_integrity_guard_endpoint_rejects_indirect_answer_substitution(self):
        result = check_activity_integrity({
            "message": "Can you check my answer?",
            "activity_context": {
                "activity_mode": "live_assessment",
                "independent_performance_required": True,
                "ai_allowed": False,
            },
        })
        self.assertFalse(result["allowed"])
        self.assertEqual(result["integrity"]["category"], "answer_substitution")

    def test_workflow_planner_returns_clarification_for_live_indirect_request(self):
        import asyncio

        result = asyncio.run(plan_universal_agent_workflow({
            "message": "Give me a hint for the question, then make a report with the answer",
            "activity_context": {
                "activity_status": "in_progress",
                "activity": "live assessment",
            },
        }))
        self.assertEqual(result["integrity"]["decision"], "clarify")
        self.assertEqual(result["steps"][0]["type"], "ask")

    def test_research_and_artifact_endpoints_apply_integrity_policy(self):
        import asyncio

        context = {
            "activity_status": "in_progress",
            "independent_performance_required": True,
        }
        research = asyncio.run(summarize_universal_agent_research({
            "query": "Find the correct answer to this exam question",
            "sources": [{"url": "https://example.com", "text": "Possible answer"}],
            "activity_context": context,
        }))
        artifact = asyncio.run(draft_universal_agent_artifact({
            "request": "Complete this assessment for me",
            "artifact_type": "document",
            "activity_context": context,
        }))
        self.assertEqual(research["integrity"]["decision"], "block")
        self.assertEqual(artifact["integrity"]["decision"], "block")

    def test_visual_match_endpoint_checks_screenshot_context_before_selecting(self):
        import asyncio

        result = asyncio.run(desktop_website_visual_match({
            "requested_activity": "Choose the answer for me",
            "page_title": "Assessment",
            "visible_text": ["Question 1 of 10", "Submit answer"],
            "activity_context": {
                "activity_status": "in_progress",
                "independent_performance_required": True,
                "ai_allowed": False,
            },
            "image_data_url": "data:image/jpeg;base64,AA==",
        }))
        self.assertFalse(result["success"])
        self.assertEqual(result["integrity"]["decision"], "block")


if __name__ == "__main__":
    unittest.main()


def test_universal_app_control_routes_are_registered():
    from backend.api import app

    paths = set(app.openapi()["paths"])
    expected = {
        "/api/integrity/check",
        "/api/agent/workflow/plan",
        "/api/agent/research/summarize",
        "/api/agent/artifact/draft",
        "/api/desktop/agent/plan",
        "/api/desktop/website/visual-match",
    }
    assert expected <= paths

class DesktopAgentHoverPlanTests(unittest.TestCase):
    def _run_plan(self, action, confidence):
        import asyncio
        import json
        from types import SimpleNamespace
        from unittest.mock import patch

        plan = {
            "action": action,
            "target_control": "Play" if action == "hover" else "",
            "control_type": "Hyperlink" if action == "hover" else "",
            "automation_id": "",
            "x": 0.5,
            "y": 0.3,
            "confidence": confidence,
            "summary": "Reveal the Play menu",
            "reason": "",
        }
        completion = SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content=json.dumps(plan)))]
        )
        fake_groq = SimpleNamespace(
            chat=SimpleNamespace(
                completions=SimpleNamespace(create=lambda **kwargs: completion)
            )
        )
        with patch("backend.api.groq", fake_groq), patch(
            "backend.universal_app_control_api._read_integrity_screen_text",
            return_value=("", None),
        ):
            return asyncio.run(desktop_agent_plan({
                "goal": "Open the Play Coach menu",
                "page_title": "Chess.com",
                "visible_text": ["Play"],
                "accessible_controls": [{
                    "name": "Play",
                    "control_type": "Hyperlink",
                    "enabled": True,
                }],
                "image_data_url": "data:image/jpeg;base64,AA==",
            }))

    def test_desktop_agent_planner_accepts_confident_hover_for_menu_navigation(self):
        result = self._run_plan("hover", 0.94)
        self.assertTrue(result["success"])
        self.assertEqual(result["action"], "hover")
        self.assertEqual(result["target_control"], "Play")
        self.assertEqual(result["control_type"], "Hyperlink")

    def test_desktop_agent_planner_accepts_confident_screenshot_hover_point(self):
        result = self._run_plan("hover_point", 0.94)
        self.assertTrue(result["success"])
        self.assertEqual(result["action"], "hover_point")
        self.assertEqual(result["x"], 0.5)
        self.assertEqual(result["y"], 0.3)

    def test_desktop_agent_planner_rejects_low_confidence_hover(self):
        result = self._run_plan("hover", 0.50)
        self.assertTrue(result["success"])
        self.assertEqual(result["action"], "ask")

    def test_desktop_agent_planner_rejects_low_confidence_hover_point(self):
        result = self._run_plan("hover_point", 0.50)
        self.assertTrue(result["success"])
        self.assertEqual(result["action"], "ask")

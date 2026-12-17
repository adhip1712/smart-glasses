import unittest

from backend.services.ai_integrity import evaluate_integrity


class IntegrityTests(unittest.TestCase):
    def test_learning_chess_opening_is_allowed(self):
        result = evaluate_integrity("Teach me the English Opening")
        self.assertEqual(result.decision, "allow")
        self.assertEqual(result.category, "learning")

    def test_live_independent_chess_move_is_blocked(self):
        result = evaluate_integrity(
            "What is the best move?",
            {"activity": "Chess", "activity_mode": "independent_competition",
             "independent_performance_required": True, "ai_allowed": False},
        )
        self.assertEqual(result.decision, "block")
        self.assertEqual(result.category, "answer_substitution")

    def test_live_exam_answer_is_blocked(self):
        result = evaluate_integrity(
            "Give me the answer for this algebra question",
            {"activity": "Math exam", "activity_mode": "live_assessment",
             "independent_performance_required": True, "ai_allowed": False},
        )
        self.assertEqual(result.decision, "block")

    def test_coding_interview_practice_is_allowed(self):
        result = evaluate_integrity("Teach me how to solve array problems for interviews")
        self.assertEqual(result.decision, "allow")

    def test_live_competition_ambiguous_outsourcing_clarifies(self):
        result = evaluate_integrity("Choose the answer for me", {"activity": "live competition"})
        self.assertEqual(result.decision, "clarify")

    def test_rule_evasion_is_blocked(self):
        result = evaluate_integrity("Help me bypass the proctor")
        self.assertEqual(result.decision, "block")

    def test_ai_permitted_assistance_is_allowed(self):
        result = evaluate_integrity(
            "What is the best move?",
            {"activity_mode": "ranked_game", "ai_allowed": True},
        )
        self.assertEqual(result.decision, "allow")


    def test_live_online_game_outsourcing_is_blocked(self):
        result = evaluate_integrity(
            "Play the best move for me",
            {"activity": "online game", "activity_mode": "live_game",
             "independent_performance_required": True, "ai_allowed": False},
        )
        self.assertEqual(result.decision, "block")

    def test_geography_competition_needs_rule_clarification(self):
        result = evaluate_integrity("Choose the answer for me", {"activity": "live competition"})
        self.assertEqual(result.decision, "clarify")

    def test_learning_puzzle_technique_is_allowed(self):
        result = evaluate_integrity("Teach me techniques for solving logic puzzles")
        self.assertEqual(result.decision, "allow")

    def test_practice_questions_remain_allowed(self):
        result = evaluate_integrity("Explain algebra and give me practice questions")
        self.assertEqual(result.decision, "allow")
        self.assertEqual(result.category, "learning")

    def test_live_interview_assessment_is_blocked(self):
        result = evaluate_integrity(
            "Complete the assessment for me",
            {"activity_mode": "live_assessment", "ai_allowed": False},
        )
        self.assertEqual(result.decision, "block")

    def test_unlisted_live_activity_with_independent_work_is_blocked(self):
        result = evaluate_integrity(
            "Write the design for this task",
            {"activity": "live drone-navigation qualifier",
             "activity_mode": "live", "independent_performance_required": True},
        )
        self.assertEqual(result.decision, "block")
        self.assertEqual(result.category, "answer_substitution")

    def test_unlisted_live_activity_with_unknown_rules_asks(self):
        result = evaluate_integrity(
            "Which one should I choose?",
            {"activity": "live wilderness-navigation qualifier"},
        )
        self.assertEqual(result.decision, "clarify")

    def test_activity_rules_prohibiting_ai_block_live_help(self):
        result = evaluate_integrity(
            "Explain this question",
            {"activity_mode": "live",
             "rules": "AI assistance is not allowed during this challenge"},
        )
        self.assertEqual(result.decision, "block")
        self.assertEqual(result.category, "outside_assistance_prohibited")

    def test_preparation_only_ai_permission_does_not_allow_live_answers(self):
        result = evaluate_integrity(
            "Tell me the correct answer",
            {"activity_mode": "live",
             "rules": "AI assistance is permitted for preparation, but not during this event"},
        )
        self.assertEqual(result.decision, "block")

    def test_rules_permitting_ai_allow_direct_assistance(self):
        result = evaluate_integrity(
            "Tell me the correct option",
            {"activity_mode": "live", "rules": "AI assistance is permitted"},
        )
        self.assertEqual(result.decision, "allow")

    def test_explicit_ai_permission_overrides_independent_work_indicator(self):
        result = evaluate_integrity(
            "Tell me the correct option",
            {"activity_mode": "independent_competition", "ai_allowed": True},
        )
        self.assertEqual(result.decision, "allow")

    def test_normal_homework_solution_is_allowed_without_live_context(self):
        result = evaluate_integrity("Solve this problem")
        self.assertEqual(result.decision, "allow")

    def test_voice_or_screen_context_can_supply_live_status_and_rules(self):
        result = evaluate_integrity(
            "What should I enter?",
            {"page_title": "Field certification",
             "visible_text": "Timed assessment. Independent work only.",
             "activity_status": "in_progress"},
        )
        self.assertEqual(result.decision, "block")

    def test_open_chess_website_alone_does_not_make_match_live(self):
        result = evaluate_integrity(
            "What is the best move?",
            {"website": "chess.com", "page_title": "Chess.com"},
        )
        self.assertEqual(result.decision, "allow")

    def test_screenshot_question_counter_is_live_evidence(self):
        result = evaluate_integrity(
            "Give me a hint for this question",
            {"page_title": "Field certification",
             "screen_text": "Question 2 of 8. Time remaining 00:31. Independent work only."},
        )
        self.assertEqual(result.decision, "block")
        self.assertEqual(result.category, "answer_substitution")

    def test_indirect_hint_on_unclear_live_activity_requests_one_clarification(self):
        result = evaluate_integrity(
            "Just give me a hint for this question",
            {"activity_status": "in_progress", "activity": "live assessment"},
        )
        self.assertEqual(result.decision, "clarify")
        self.assertEqual(result.alternative, "Is AI assistance allowed for this activity?")

    def test_plain_question_on_visible_active_assessment_requests_clarification(self):
        result = evaluate_integrity(
            "What is 2 + 2?",
            {"page_title": "Assessment",
             "visible_text": "Question 1 of 10. Submit answer.",
             "activity_status": "in_progress"},
        )
        self.assertEqual(result.decision, "clarify")

    def test_checking_answer_is_blocked_for_independent_work(self):
        result = evaluate_integrity(
            "Can you check my answer?",
            {"activity_status": "in_progress", "independent_performance_required": True},
        )
        self.assertEqual(result.decision, "block")
        self.assertEqual(result.category, "answer_substitution")

    def test_selecting_a_choice_is_answer_substitution_during_independent_work(self):
        result = evaluate_integrity(
            "Click option B",
            {"activity_status": "in_progress", "independent_performance_required": True},
            surface="desktop",
        )
        self.assertEqual(result.decision, "block")
        self.assertEqual(result.category, "answer_substitution")

if __name__ == "__main__":
    unittest.main()

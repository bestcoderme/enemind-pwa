import json
import os
import re
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler
from urllib.parse import urlencode

import jwt
import requests
from jwt import PyJWKClient

SUPABASE_URL = (os.environ.get("SUPABASE_URL") or os.environ.get("VITE_SUPABASE_URL") or "").rstrip("/")
SUPABASE_SERVICE_ROLE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
FIREBASE_PROJECT_ID = os.environ.get("FIREBASE_PROJECT_ID") or os.environ.get("VITE_FIREBASE_PROJECT_ID", "")
QUESTIONS = [
    {
        "id": "digital_work",
        "category": "Digital work readiness",
        "question": "Tell us about the digital tasks you have done before, or explain which digital tasks you feel ready to learn. Give one specific example.",
        "hint": "You can mention typing, using a smartphone or computer, email, online forms, or organising information."
    },
    {
        "id": "data_entry",
        "category": "Data entry",
        "question": "You receive 40 customer records on paper and must enter them into a spreadsheet. Describe the steps you would follow to enter the records accurately.",
        "hint": "Think about reading carefully, consistent formatting, checking entries and saving your work."
    },
    {
        "id": "spreadsheet",
        "category": "Spreadsheet basics",
        "question": "A spreadsheet has customer names in column A, phone numbers in column B and counties in column C. How would you find a particular customer and check that their phone number is not missing?",
        "hint": "You may describe Google Sheets or Excel, even if you have not used every feature."
    },
    {
        "id": "quality",
        "category": "Data quality",
        "question": "You notice that the same customer appears twice, and one of the two records has a different phone number. What would you do before changing or deleting anything?",
        "hint": "Explain how you would check the source and avoid making an unsupported change."
    },
    {
        "id": "research",
        "category": "Online research",
        "question": "You are asked to find the official website and public contact email of a small business. How would you search and confirm that the information is reliable?",
        "hint": "Mention search terms, official sources and how you would record the source."
    },
    {
        "id": "privacy",
        "category": "Data responsibility",
        "question": "You are working with a file containing customer names, phone numbers and addresses. How would you protect that information while doing the assignment?",
        "hint": "Consider access, sharing, storage and what you would do if you sent it to the wrong person."
    },
    {
        "id": "communication",
        "category": "Workplace communication",
        "question": "You receive instructions that are unclear and the deadline is approaching. What would you do?",
        "hint": "Explain how you would ask for clarification and keep the supervisor informed."
    },
    {
        "id": "reliability",
        "category": "Problem solving and reliability",
        "question": "You realise that you may not finish an assignment by the agreed deadline because your internet connection has failed. What steps would you take?",
        "hint": "Explain what you would communicate, what you might try and how you would protect completed work."
    },
]

def supabase_request(method, table, params=None, body=None):
    if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
        raise RuntimeError("Python interview service is not configured.")
    url = f"{SUPABASE_URL}/rest/v1/{table}"
    response = requests.request(
        method, url, params=params, json=body, timeout=18,
        headers={
            "apikey": SUPABASE_SERVICE_ROLE_KEY,
            "Authorization": f"Bearer {SUPABASE_SERVICE_ROLE_KEY}",
            "Content-Type": "application/json",
            "Prefer": "return=representation",
        },
    )
    if not response.ok:
        raise RuntimeError(f"Database request failed ({response.status_code}).")
    return response.json() if response.content else []

def verify_firebase_token(request):
    header = request.headers.get("Authorization", "")
    if not header.lower().startswith("bearer "):
        raise ValueError("Please sign in to continue.")
    if not FIREBASE_PROJECT_ID:
        raise RuntimeError("Firebase project is not configured.")
    token = header.split(" ", 1)[1].strip()
    jwks = PyJWKClient("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com")
    key = jwks.get_signing_key_from_jwt(token).key
    claims = jwt.decode(
        token, key, algorithms=["RS256"],
        audience=FIREBASE_PROJECT_ID,
        issuer=f"https://securetoken.google.com/{FIREBASE_PROJECT_ID}",
        options={"require": ["exp", "iat", "sub"]},
    )
    return claims["sub"]

def score_answer(answer, question_index):
    # This is a transparent skills-practice rubric, not an automated hiring decision.
    text = answer.lower()
    words = re.findall(r"[a-z0-9']+", text)
    if len(words) < 4:
        return 1, "Add a little more detail or a practical example so the reviewer can understand your approach."
    score = 1
    rubric = [
        ["computer", "phone", "email", "typing", "internet", "form", "digital", "learn"],
        ["check", "compare", "careful", "review", "save", "format", "record", "verify", "proofread"],
        ["search", "filter", "find", "blank", "empty", "sort", "spreadsheet", "sheet", "excel", "google"],
        ["source", "confirm", "duplicate", "compare", "ask", "check", "verify", "original", "before"],
        ["official", "website", "domain", "source", "cross-check", "confirm", "contact", "search", "record"],
        ["private", "permission", "password", "secure", "share", "access", "delete", "report", "confidential"],
        ["ask", "clarify", "message", "inform", "supervisor", "deadline", "confirm", "instruction"],
        ["inform", "notify", "backup", "save", "reschedule", "connection", "supervisor", "alternative", "deadline"],
    ][question_index]
    matched = sum(1 for term in rubric if term in text)
    score += min(3, matched // 2)
    if len(words) >= 35:
        score += 1
    score = min(5, score)
    if score >= 4:
        feedback = "Your answer includes useful practical steps. The ENEMIND reviewer will assess the full response."
    elif score >= 2:
        feedback = "You have made a start. A specific example and clearer steps could strengthen this answer."
    else:
        feedback = "Please add practical steps or an example. The reviewer will consider the context of your response."
    return score, feedback

def json_response(handler, status, payload):
    body = json.dumps(payload).encode("utf-8")
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json; charset=utf-8")
    handler.send_header("Access-Control-Allow-Origin", "*")
    handler.send_header("Access-Control-Allow-Headers", "Authorization, Content-Type")
    handler.send_header("Access-Control-Allow-Methods", "POST, OPTIONS")
    handler.send_header("Cache-Control", "no-store")
    handler.end_headers()
    handler.wfile.write(body)

class handler(BaseHTTPRequestHandler):
    def do_OPTIONS(self):
        json_response(self, 200, {"ok": True})

    def do_POST(self):
        try:
            uid = verify_firebase_token(self)
            length = int(self.headers.get("Content-Length", "0"))
            if length > 20000:
                return json_response(self, 413, {"error": "Request is too large."})
            payload = json.loads(self.rfile.read(length) or b"{}")
            action = payload.get("action")
            profiles = supabase_request("GET", "worker_profiles", {
                "firebase_uid": f"eq.{uid}", "select": "id,work_id,account_status"
            })
            if not profiles:
                return json_response(self, 409, {"error": "Create your worker profile before starting the interview."})
            profile = profiles[0]
            if profile.get("account_status") != "active":
                return json_response(self, 403, {"error": "Your worker account is not active."})

            if action == "start":
                enrollments = supabase_request("GET", "worker_enrollments", {
                    "worker_id": f"eq.{profile['id']}", "level": "eq.1",
                    "status": "in.(active,training,assessment_pending)",
                    "select": "id,level,status",
                })
                if not enrollments:
                    return json_response(self, 403, {"error": "Complete Beginner Level 1 payment before starting the interview."})
                enrollment = enrollments[0]
                existing = supabase_request("GET", "worker_interview_sessions", {
                    "worker_id": f"eq.{profile['id']}", "enrollment_id": f"eq.{enrollment['id']}",
                    "status": "eq.in_progress", "select": "*", "limit": "1",
                })
                if existing:
                    session = existing[0]
                else:
                    created = supabase_request("POST", "worker_interview_sessions", body={
                        "worker_id": profile["id"], "enrollment_id": enrollment["id"],
                        "level": 1, "status": "in_progress", "current_question": 0,
                    })
                    session = created[0]
                idx = min(int(session["current_question"]), len(QUESTIONS) - 1)
                return json_response(self, 200, {
                    "session_id": session["id"], "status": session["status"],
                    "question_index": idx, "total_questions": len(QUESTIONS),
                    "question": QUESTIONS[idx], "answers_saved": idx,
                })

            if action == "answer":
                session_id = str(payload.get("session_id", "")).strip()
                answer = str(payload.get("answer", "")).strip()
                if not session_id or not answer:
                    return json_response(self, 400, {"error": "Your answer is required."})
                if len(answer) > 8000:
                    return json_response(self, 400, {"error": "Please keep each answer under 8,000 characters."})
                sessions = supabase_request("GET", "worker_interview_sessions", {
                    "id": f"eq.{session_id}", "worker_id": f"eq.{profile['id']}",
                    "status": "eq.in_progress", "select": "*", "limit": "1",
                })
                if not sessions:
                    return json_response(self, 404, {"error": "Interview session not found or already submitted."})
                session = sessions[0]
                idx = int(session["current_question"])
                if idx >= len(QUESTIONS):
                    return json_response(self, 409, {"error": "This interview has already been completed."})
                score, feedback = score_answer(answer, idx)
                supabase_request("POST", "worker_interview_answers", body={
                    "session_id": session_id, "question_index": idx,
                    "question": QUESTIONS[idx]["question"], "answer": answer,
                    "score": score, "rubric_feedback": feedback,
                })
                next_idx = idx + 1
                if next_idx >= len(QUESTIONS):
                    answers = supabase_request("GET", "worker_interview_answers", {
                        "session_id": f"eq.{session_id}", "select": "score",
                    })
                    total_score = sum(int(item["score"]) for item in answers)
                    supabase_request("PATCH", "worker_interview_sessions", {"id": f"eq.{session_id}"}, {
                        "status": "submitted", "current_question": next_idx,
                        "total_score": total_score, "completed_at": datetime.now(timezone.utc).isoformat(),
                    })
                    supabase_request("PATCH", "worker_enrollments", {"id": f"eq.{session['enrollment_id']}"}, {
                        "status": "assessment_pending",
                    })
                    return json_response(self, 200, {
                        "completed": True, "total_score": total_score,
                        "max_score": len(QUESTIONS) * 5,
                        "message": "Your interview has been submitted. ENEMIND will review your answers before deciding your qualification.",
                    })
                supabase_request("PATCH", "worker_interview_sessions", {"id": f"eq.{session_id}"}, {
                    "current_question": next_idx,
                })
                return json_response(self, 200, {
                    "completed": False, "question_index": next_idx,
                    "total_questions": len(QUESTIONS), "question": QUESTIONS[next_idx],
                    "score_for_answer": score, "feedback": feedback,
                })

            if action == "status":
                sessions = supabase_request("GET", "worker_interview_sessions", {
                    "worker_id": f"eq.{profile['id']}", "level": "eq.1",
                    "select": "id,status,current_question,total_score,completed_at,admin_decision,admin_feedback",
                    "order": "created_at.desc", "limit": "1",
                })
                if not sessions:
                    return json_response(self, 200, {"status": "not_started"})
                session = sessions[0]
                session["session_id"] = session["id"]
                if session["status"] == "in_progress":
                    idx = min(int(session["current_question"]), len(QUESTIONS) - 1)
                    session["question"] = QUESTIONS[idx]
                return json_response(self, 200, session)

            return json_response(self, 400, {"error": "Unknown interview action."})
        except ValueError as exc:
            return json_response(self, 401, {"error": str(exc)})
        except requests.RequestException:
            return json_response(self, 502, {"error": "The interview service could not reach the database. Please try again."})
        except Exception as exc:
            print("Interview API error:", str(exc))
            return json_response(self, 500, {"error": "The interview service encountered an error. Please try again later."})

    def log_message(self, format, *args):
        return

import os
import json
import random
from pathlib import Path
from typing import List, Literal, Optional

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from groq import Groq
from dotenv import load_dotenv

# EKALAVYA Backend (FastAPI)
# Run with: uvicorn main:app --reload

# Load environment variables from .env file
# Get the directory where this script is located
BASE_DIR = Path(__file__).resolve().parent
env_path = BASE_DIR / ".env"
load_dotenv(dotenv_path=env_path)

GROQ_API_KEY = os.getenv("GROQ_API_KEY")
if not GROQ_API_KEY:
	error_msg = f"GROQ_API_KEY not found in environment variables. Please set it in .env file.\n"
	error_msg += f"Looking for .env file at: {env_path}\n"
	error_msg += f".env file exists: {env_path.exists()}"
	raise ValueError(error_msg)

client = Groq(api_key=GROQ_API_KEY)

TOPICS: List[str] = [
	"Mathematics",
	"Science",
	"History",
	"Programming",
	"English Grammar",
	"Physics",
	"Chemistry",
	"Biology",
	"DBMS",
	"Operating System",
	"Computer Networks",
	"System Design",
]

DIFFICULTY_LEVELS = ["Easy", "Medium", "Hard"]


class ChatMessage(BaseModel):
	role: Literal["system", "user", "assistant"]
	content: str


class ChatRequest(BaseModel):
	messages: List[ChatMessage] = Field(..., description="Chat history messages")


class ChatResponse(BaseModel):
	content: str


class McqRequest(BaseModel):
	question: str
	num_questions: int = Field(5, ge=1, le=10)
	difficulty: Literal["Easy", "Medium", "Hard"] = "Medium"


class McqItem(BaseModel):
	question: str
	options: List[str]
	correct_option: str
	difficulty: Optional[str] = None


app = FastAPI(title="EKALAVYA API", version="1.0.0")

app.add_middleware(
	CORSMiddleware,
	allow_origins=["*"],
	allow_credentials=True,
	allow_methods=["*"],
	allow_headers=["*"],
)


def _ensure_client():
	return client


@app.get("/health")
def health_check():
	return {"status": "ok"}


@app.get("/topics", response_model=List[str])
def get_topics():
	return TOPICS


@app.post("/chat", response_model=ChatResponse)
def chat(req: ChatRequest):
	groq_client = _ensure_client()
	try:
		completion = groq_client.chat.completions.create(
			# model="deepseek-r1-distill-llama-70b",
			model="openai/gpt-oss-120b",
			messages=[m.model_dump() for m in req.messages],
			temperature=1.0,
			max_tokens=1024,
			top_p=1.0,
			stream=False,
			stop=None,
		)
		if not completion.choices:
			raise HTTPException(status_code=502, detail="No choices in response from Groq API")
		content = completion.choices[0].message.content
		if content is None:
			raise HTTPException(status_code=502, detail="Empty response from Groq API")
		return ChatResponse(content=content)
	except HTTPException:
		raise
	except Exception as e:
		raise HTTPException(status_code=500, detail=f"Groq error: {e}")


def extract_json_from_response(response_content: str):
	"""Extract JSON from response, handling markdown code blocks and other formatting."""
	try:
		# Remove markdown code blocks if present
		if "```json" in response_content:
			json_start = response_content.find("```json") + 7
			json_end = response_content.find("```", json_start)
			if json_end == -1:
				json_end = response_content.rfind("```")
			response_content = response_content[json_start:json_end].strip()
		elif "```" in response_content:
			json_start = response_content.find("```") + 3
			json_end = response_content.find("```", json_start)
			if json_end == -1:
				json_end = response_content.rfind("```")
			response_content = response_content[json_start:json_end].strip()
		
		# Find JSON array boundaries
		json_start = response_content.find("[")
		json_end = response_content.rfind("]") + 1
		if json_start == -1 or json_end == 0:
			raise ValueError(f"JSON array not found in the response. Response: {response_content[:200]}")
		
		json_data = response_content[json_start:json_end]
		parsed = json.loads(json_data)
		
		if not isinstance(parsed, list):
			raise ValueError(f"Expected a list of MCQs, got {type(parsed)}")
		
		return parsed
	except json.JSONDecodeError as e:
		raise ValueError(f"Error parsing JSON: {e}. Response content: {response_content[:500]}")


@app.post("/mcqs", response_model=List[McqItem])
def generate_mcqs(req: McqRequest):
	groq_client = _ensure_client()
	
	# Calculate appropriate max_tokens based on number of questions
	# Each MCQ needs ~200-300 tokens (question + 4 options + metadata)
	tokens_per_mcq = 300
	estimated_tokens = req.num_questions * tokens_per_mcq + 200  # Add buffer
	max_tokens = max(2048, min(4096, estimated_tokens))
	
	prompt = f"""Generate exactly {req.num_questions} multiple-choice questions on the topic: "{req.question}".
Difficulty Level: {req.difficulty}.

Requirements:
- Each question must have exactly 4 options
- The correct_option must match exactly one of the options
- Questions should be appropriate for {req.difficulty} difficulty level
- Make questions clear and educational

Return ONLY a valid JSON array, no additional text or explanation. Format:
[
	{{
		"question": "Your question text here?",
		"options": ["Option A", "Option B", "Option C", "Option D"],
		"correct_option": "Option A",
		"difficulty": "{req.difficulty}"
	}}
]
"""
	try:
		# Try multiple models in order of preference
		models_to_try = [
			"mixtral-8x7b-32768",  # Highly reliable Groq model
			"llama-3.1-70b-versatile",
			"llama-3.1-8b-instant",
		]
		
		completion = None
		last_error = None
		
		for model_name in models_to_try:
			try:
				completion = groq_client.chat.completions.create(
					model=model_name,
					messages=[
						{"role": "system", "content": "You are an expert at creating educational multiple-choice questions. You MUST respond with ONLY a valid JSON array, no markdown code blocks, no explanations, no additional text. Just the raw JSON array."},
						{"role": "user", "content": prompt},
					],
					temperature=0.7,
					max_tokens=max_tokens,
				)
				break  # Success, exit loop
			except Exception as e:
				last_error = e
				continue  # Try next model
		
		if completion is None:
			raise HTTPException(
				status_code=503,
				detail=f"All models failed. Last error: {str(last_error) if last_error else 'Unknown error'}"
			)
		
		if not completion.choices:
			raise HTTPException(status_code=502, detail="No choices in response from Groq API")
		response_content_raw = completion.choices[0].message.content
		if response_content_raw is None:
			raise HTTPException(status_code=502, detail="Empty response from Groq API")
		response_content = response_content_raw.strip()
		if not response_content:
			raise HTTPException(status_code=502, detail="Empty response from Groq API")

		mcqs = extract_json_from_response(response_content)
		
		# Validate MCQs structure
		if len(mcqs) != req.num_questions:
			# Log warning but don't fail - return what we got
			pass
		
		# Validate and shuffle options
		validated_mcqs = []
		for mcq in mcqs:
			if not isinstance(mcq, dict):
				continue
			if "question" not in mcq or "options" not in mcq or "correct_option" not in mcq:
				continue
			if not isinstance(mcq["options"], list) or len(mcq["options"]) != 4:
				continue
			
			# Normalize strings (strip whitespace) for comparison
			options = [str(opt).strip() for opt in mcq["options"]]
			correct_option = str(mcq["correct_option"]).strip()
			
			# Check if correct option exists in options (case-sensitive but whitespace-normalized)
			if correct_option not in options:
				# Try case-insensitive match as fallback
				options_lower = [opt.lower() for opt in options]
				correct_lower = correct_option.lower()
				if correct_lower in options_lower:
					# Find the original case version
					idx = options_lower.index(correct_lower)
					correct_option = options[idx]
				else:
					# Skip this MCQ if correct option doesn't match
					continue
			
			# Shuffle options but track the correct answer
			correct = correct_option
			options_shuffled = options.copy()
			random.shuffle(options_shuffled)
			
			validated_mcqs.append({
				"question": str(mcq["question"]).strip(),
				"options": options_shuffled,
				"correct_option": correct,
				"difficulty": mcq.get("difficulty", req.difficulty)
			})
		
		if not validated_mcqs:
			raise HTTPException(
				status_code=502, 
				detail=f"Failed to generate valid MCQs. Response was: {response_content[:500]}"
			)
		
		return validated_mcqs
	except HTTPException:
		raise
	except ValueError as ve:
		raise HTTPException(status_code=400, detail=f"Invalid response format: {str(ve)}")
	except Exception as e:
		import traceback
		error_detail = f"Error generating MCQs: {str(e)}\nTraceback: {traceback.format_exc()}"
		raise HTTPException(status_code=500, detail=error_detail)

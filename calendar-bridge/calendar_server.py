"""
Portal Scanner → Google Calendar Bridge Server
Run this once before using the extension. It will open a browser for OAuth,
then stay running to receive events from the Chrome extension.

Requirements:
    pip install google-auth-oauthlib google-auth-httplib2 google-api-python-client flask flask-cors

Usage:
    python calendar_server.py
"""

import os
import json
import datetime
from flask import Flask, request, jsonify
from flask_cors import CORS
from google.oauth2.credentials import Credentials
from google_auth_oauthlib.flow import InstalledAppFlow
from google.auth.transport.requests import Request
from googleapiclient.discovery import build

# ─── Config ────────────────────────────────────────────────────────────────────
SCOPES = ['https://www.googleapis.com/auth/calendar']
CREDENTIALS_FILE = 'credentials.json'   # Your downloaded credentials.json
TOKEN_FILE = 'token.json'               # Auto-created after first login
PORT = 5678                             # Must match the extension's SERVER_URL
CALENDAR_ID = 'primary'                 # 'primary' = your main Google Calendar
# ───────────────────────────────────────────────────────────────────────────────

app = Flask(__name__)
CORS(app, resources={r"/*": {"origins": "*"}})   # Allow Chrome extension origin


def get_calendar_service():
    """Authenticate and return a Google Calendar API service object."""
    creds = None

    if os.path.exists(TOKEN_FILE):
        creds = Credentials.from_authorized_user_file(TOKEN_FILE, SCOPES)

    if not creds or not creds.valid:
        if creds and creds.expired and creds.refresh_token:
            creds.refresh(Request())
        else:
            if not os.path.exists(CREDENTIALS_FILE):
                raise FileNotFoundError(
                    f"'{CREDENTIALS_FILE}' not found. "
                    "Place your Google Console credentials.json in the same folder as this script."
                )
            flow = InstalledAppFlow.from_client_secrets_file(CREDENTIALS_FILE, SCOPES)
            creds = flow.run_local_server(port=0)

        with open(TOKEN_FILE, 'w') as token:
            token.write(creds.to_json())
        print("✅ Google Calendar authenticated! Token saved to token.json")

    return build('calendar', 'v3', credentials=creds)


def create_calendar_event(service, task: dict) -> dict:
    """
    Convert a portal task dict into a Google Calendar event and insert it.

    task fields expected:
        text       – event title
        date       – 'YYYY-MM-DD'
        time       – 'HH:MM'
        priority   – 'High' | 'Medium' | 'Low'
        category   – e.g. 'Academics'
        isPortal   – bool
    """
    title = task.get('text', 'Untitled Task')
    date_str = task.get('date', datetime.date.today().isoformat())
    time_str = task.get('time', '23:59')
    priority = task.get('priority', 'Medium')

    # Build start/end datetimes (events are 1 hour long)
    try:
        start_dt = datetime.datetime.strptime(f"{date_str} {time_str}", "%Y-%m-%d %H:%M")
    except ValueError:
        start_dt = datetime.datetime.combine(
            datetime.date.fromisoformat(date_str),
            datetime.time(23, 59)
        )
    end_dt = start_dt + datetime.timedelta(hours=1)

    # Color based on priority (Google Calendar color IDs)
    color_map = {'High': '11', 'Medium': '5', 'Low': '2'}   # Red / Yellow / Sage
    color_id = color_map.get(priority, '5')

    event_body = {
        'summary': f"📚 {title}",
        'description': (
            f"Added automatically by Portal Scanner Extension\n"
            f"Priority: {priority}\n"
            f"Category: {task.get('category', 'Academics')}"
        ),
        'colorId': color_id,
        'start': {
            'dateTime': start_dt.isoformat(),
            'timeZone': 'Asia/Karachi',   # ← Change if needed
        },
        'end': {
            'dateTime': end_dt.isoformat(),
            'timeZone': 'Asia/Karachi',
        },
        'reminders': {
            'useDefault': False,
            'overrides': [
                {'method': 'popup',  'minutes': 60},    # 1 hour before
                {'method': 'popup',  'minutes': 1440},  # 1 day before
                {'method': 'email',  'minutes': 1440},  # Email 1 day before
            ],
        },
    }

    result = service.events().insert(calendarId=CALENDAR_ID, body=event_body).execute()
    print(f"  ✅ Created event: '{title}' → {result.get('htmlLink')}")
    return result


# ─── Routes ────────────────────────────────────────────────────────────────────

@app.route('/health', methods=['GET'])
def health():
    return jsonify({'status': 'running', 'message': 'Portal Scanner bridge is active'})


@app.route('/sync', methods=['POST'])
def sync_tasks():
    """
    Receive a JSON array of task objects from the Chrome extension
    and add each one to Google Calendar.
    """
    data = request.get_json(force=True, silent=True)
    if not data or 'tasks' not in data:
        return jsonify({'error': 'No tasks provided'}), 400

    tasks = data['tasks']
    if not isinstance(tasks, list) or len(tasks) == 0:
        return jsonify({'added': 0, 'message': 'No tasks to sync'})

    try:
        service = get_calendar_service()
    except FileNotFoundError as e:
        return jsonify({'error': str(e)}), 500

    added = 0
    errors = []

    for task in tasks:
        try:
            create_calendar_event(service, task)
            added += 1
        except Exception as e:
            print(f"  ❌ Failed to add '{task.get('text')}': {e}")
            errors.append({'task': task.get('text'), 'error': str(e)})

    response = {
        'added': added,
        'total': len(tasks),
        'errors': errors,
        'message': f"Successfully added {added}/{len(tasks)} events to Google Calendar"
    }
    print(f"\n📅 Sync complete: {added}/{len(tasks)} events added\n")
    return jsonify(response)


# ─── Main ───────────────────────────────────────────────────────────────────────

if __name__ == '__main__':
    print("=" * 60)
    print("  Portal Scanner → Google Calendar Bridge")
    print("=" * 60)
    print(f"\n  Checking Google Calendar authentication...")

    # Trigger OAuth on startup so the browser opens immediately
    try:
        get_calendar_service()
        print(f"\n  ✅ Ready! Listening on http://localhost:{PORT}")
        print(f"  Keep this terminal open while using the extension.\n")
    except Exception as e:
        print(f"\n  ❌ Auth error: {e}\n")

    app.run(host='localhost', port=PORT, debug=False)

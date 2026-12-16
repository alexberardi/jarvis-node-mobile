"""Listing copy used by both App Store Connect and Google Play push scripts.

Edit this file to update store listings; both push scripts will pick up the
changes on the next run. Keep `STORE-LISTING.md` aligned with this content.

The demo-account password for store review is read from the
``DEMO_ACCOUNT_PASSWORD`` env var so it is never committed. Export it before
running the review-submission scripts (``push_asc.py``).
"""

import os

# ── Shared across stores ─────────────────────────────────────────────────────
SUBTITLE = "Voice and home, fully private"

PRIVACY_POLICY_URL = "https://docs.jarvisautomation.dev/security/privacy-policy/"
MARKETING_URL = "https://docs.jarvisautomation.dev"
SUPPORT_URL = "https://docs.jarvisautomation.dev"

COPYRIGHT = "© 2026 Jarvis Automation LLC"

KEYWORDS = (
    "voice assistant,smart home,home automation,self hosted,"
    "private,routines,raspberry pi,iot,assistant"
)

PROMOTIONAL_TEXT = (
    "Self-hosted voice assistant for your home. Control devices by voice, "
    "design custom routines, and keep every word on your own server. No cloud required."
)

SHORT_DESCRIPTION = (
    "Private, self-hosted voice assistant for your smart home and Pi voice nodes."
)

DESCRIPTION = """Jarvis Automation is a private, self-hosted voice assistant for your home.

Pair a Raspberry Pi Zero (or any node) once with a QR code, connect your smart devices, and Jarvis listens, responds, and runs your routines — all on hardware you own. No third-party servers, no analytics, no tracking. Your voice, your data, your house.

WHAT YOU CAN DO

• Chat with Jarvis from your phone — handy when speaking out loud isn't an option.
• Link your Discord or Slack account and talk to Jarvis there too, including voice clips.
• Provision Pi Zero voice nodes in minutes with QR-code pairing and guided Wi-Fi setup.
• Control lights, locks, plugs, thermostats, cameras, and speakers across Home Assistant, Hue, LIFX, Govee, Kasa, Nest, Schlage, SimpliSafe, Z-Wave, and more.
• Organize devices into rooms (rooms can nest — Upstairs > Bedroom) so Jarvis picks the right device when you say "the bedroom light".
• Design routines that trigger by voice or run quietly in the background, then drop alerts into your inbox.
• Browse the Pantry — an open package store of voice commands, background tasks, and integrations. Install on whichever nodes you choose.
• Watch your cameras live and talk through them, and draw the porch areas Jarvis watches.
• Opt in to facial recognition so Jarvis greets your household by name at the door; faces stay on your server.
• Enroll your voice profile so Jarvis recognizes which household member is speaking.
• Invite family members to a shared household with admin / power-user / member roles.

PRIVATE BY DESIGN

• Self-hosted by default. Voice recordings, transcripts, and commands stay on the server you run.
• Per-node secrets (API keys, OAuth tokens) are encrypted with AES-256 using a key that never leaves your phone.
• No analytics, advertising, crash reporting, or tracking SDKs in the app — ever.
• Push notifications are optional and can be disabled for a fully on-network experience.
• Open source. Inspect the code, fork it, run it yourself.

WORKS WITH

Home Assistant, Philips Hue, LIFX, Govee, TP-Link Kasa, Nest, Schlage, SimpliSafe, Z-Wave, Spotify, Pandora, Music Assistant, Google Calendar, Drive, Gmail, OpenWeather, Meteo, and more — all configurable per node.

REQUIREMENTS

Jarvis Automation is the mobile client for a Jarvis backend. You'll need a Jarvis server running on your network (Mac, Linux, Docker, or a hosted instance).

OPEN SOURCE

Jarvis is fully open source. Source, docs, and self-hosting instructions: https://docs.jarvisautomation.dev

QUESTIONS

Email help@jarvisautomation.io or open an issue on GitHub."""

# ── App Store Review ─────────────────────────────────────────────────────────
DEMO_CONFIG_URL = "https://config.jarvisautomation.io"
DEMO_ACCOUNT_EMAIL = "demo@jarvisautomation.io"
# Read from env so the live demo credential is never committed. Unrelated
# imports (e.g. SHOTS) still resolve; the review-push scripts that actually
# submit this value require the env var to be set.
DEMO_ACCOUNT_PASSWORD = os.environ.get("DEMO_ACCOUNT_PASSWORD", "")

REVIEW_NOTES = f"""Jarvis Automation is the mobile client for a self-hosted home voice assistant. It pairs Raspberry Pi voice nodes, controls smart-home devices, and provides a chat-style interface to a backend running on the user's own server.

Sign-in for review:
1. Launch the app — you'll see the landing screen ("Jarvis").
2. Tap the server icon in the top-right corner (labeled "Set server URL").
3. In the "Server URL" dialog, enter {DEMO_CONFIG_URL} and tap Save.
4. Tap "Log In" and sign in with:
   Email: {DEMO_ACCOUNT_EMAIL}
   Password: {DEMO_ACCOUNT_PASSWORD}
5. The Chat tab opens an in-app chat with Jarvis. The Devices, Pantry, Routines, and Household tabs show data from this hosted demo backend.

Setting the server URL points the app at our hosted demo Jarvis backend so the rest of the app can be exercised without a physical Pi node. The full provisioning flow requires a physical Pi Zero voice node and is not testable in the simulator, but the rest of the app (chat, browsing routines, browsing devices, browsing the Pantry package store, settings, household management) is fully exercisable with the demo account above.

Camera permission: used to scan QR codes during node pairing, to take photos the user sends to Jarvis in chat, and, only if the household turns facial recognition on, to take photos of the user's own face. Face photos are sent only to the user's own Jarvis server, which keeps a numeric face description and discards the photos; nothing goes to Jarvis Automation infrastructure.
Microphone permission: used to capture speech for the in-app voice chat, and to talk through a home camera's speaker while the Talk button is held. Audio goes only to the user's own Jarvis server and is not transmitted to Jarvis Automation infrastructure.
Local network permission: used to auto-discover the Jarvis server on the user's Wi-Fi.

No analytics, advertising, or tracking SDKs.
Open source: https://docs.jarvisautomation.dev

Support: help@jarvisautomation.io"""

REVIEW_CONTACT = {
    "contactFirstName": "Alex",
    "contactLastName": "Berardi",
    "contactEmail": os.environ.get("ASC_CONTACT_EMAIL", "alex@jarvisautomation.io"),
    "contactPhone": os.environ.get("ASC_CONTACT_PHONE", ""),
    "demoAccountRequired": True,
    "demoAccountName": DEMO_ACCOUNT_EMAIL,
    "demoAccountPassword": DEMO_ACCOUNT_PASSWORD,
    "notes": REVIEW_NOTES,
}

# Google Play "App access" instructions (UI-only — no Play Developer API field;
# paste into Play Console → App content → App access). Kept here so ASC and Play
# stay in sync from one source.
PLAY_APP_ACCESS_INSTRUCTIONS = f"""Sign-in is required. To reach the hosted demo backend:

1. Launch the app — you'll see the landing screen ("Jarvis").
2. Tap the server icon in the top-right corner (labeled "Set server URL").
3. In the "Server URL" dialog, enter {DEMO_CONFIG_URL} and tap Save.
4. Tap "Log In" and sign in with the username and password provided above.

This points the app at our hosted demo backend. The Chat, Devices, Pantry, Routines, and Household tabs, and Settings (from the avatar), are all exercisable without a physical Pi node. The Provisioning flow requires a real Pi Zero and is not testable on an emulator.

Camera: QR scanning during node pairing, photos for chat, and (opt-in) photos of the user's own face for facial recognition; sent only to the user's own Jarvis server.
Microphone: speech capture for the in-app voice chat and talking through a home camera while Talk is held; audio goes only to the user's own Jarvis server.
Local network: server auto-discovery.

No analytics or tracking. Open source: https://docs.jarvisautomation.dev"""

# ── Release notes (What's New) ───────────────────────────────────────────────
# Customer-facing changes from v1.0.4 to v1.0.5 (mobile main since 0b6b3a1, 2026-09-16).
# ASC limit: 4000 chars. Pushed by push_release_notes.py.
WHATS_NEW = """See who's at the door, talk to them, and let Jarvis answer when you can't.

NEW
• Camera live view: watch your cameras live with sound, and hold Talk to speak through the camera's speaker. The microphone opens only while you hold the button.
• Porch areas: draw where Jarvis should look on each camera (porch, path, driveway, street, bins), so it watches the places that matter.
• Facial recognition (opt-in, off by default): add a few photos of your face and Jarvis can greet you and your household by name at the door. Faces it doesn't know appear under People you may know, where you can name them, save them to a guest, or remove them. Face data stays on your own server.
• Doorbell alerts: a press notifies everyone in the household with a snapshot from the camera.
• Push for any signal: every automation signal now has a "Send me a push notification" switch.
• Rooms and names for nodes: move a node to a room and rename a computer from the app.
• Fan speeds: devices that list speeds or modes get quick speed chips.
• Washer, dryer and dishwasher icons.

IMPROVED
• Camera live view works away from home through your household's TURN server, with a card to set it up.
• A camera that can't be opened says why instead of "Network Error".
• A node whose encryption key was reset can be set up again on a phone that had the old key.

FIXED
• On Android, signing in to a service for a package (OAuth) returns to the app.
• The secret editor stays above the keyboard.
• General stability improvements."""

# Play limit: 500 chars per language.
PLAY_RELEASE_NOTES = (
    "New: live camera view with sound and hold to talk; porch areas; opt-in "
    "facial recognition that greets your household at the door; doorbell "
    "alerts with a snapshot; push for any signal; rooms and names for nodes; "
    "fan speed chips.\n"
    "Improved: live view away from home, clearer camera errors.\n"
    "Fixed: OAuth sign-ins on Android, the secret editor and the keyboard."
)
assert len(PLAY_RELEASE_NOTES) <= 500, "Play release notes exceed 500 chars"

# ── ASC categories ───────────────────────────────────────────────────────────
PRIMARY_CATEGORY = "LIFESTYLE"
SECONDARY_CATEGORY = "UTILITIES"

# ── Age rating answers (all "no" → 4+) ───────────────────────────────────────
AGE_RATING_ATTRS = {
    "advertising": False,
    "alcoholTobaccoOrDrugUseOrReferences": "NONE",
    "contests": "NONE",
    "gambling": False,
    "gamblingSimulated": "NONE",
    "gunsOrOtherWeapons": "NONE",
    "healthOrWellnessTopics": False,
    "kidsAgeBand": None,
    "lootBox": False,
    "medicalOrTreatmentInformation": "NONE",
    "messagingAndChat": False,
    "parentalControls": False,
    "profanityOrCrudeHumor": "NONE",
    "ageAssurance": False,
    "sexualContentGraphicAndNudity": "NONE",
    "sexualContentOrNudity": "NONE",
    "socialMedia": False,
    "horrorOrFearThemes": "NONE",
    "matureOrSuggestiveThemes": "NONE",
    "unrestrictedWebAccess": False,
    "userGeneratedContent": False,
    "violenceCartoonOrFantasy": "NONE",
    "violenceRealisticProlongedGraphicOrSadistic": "NONE",
    "violenceRealistic": "NONE",
}

# ── Screenshot ordering (used by every store push) ───────────────────────────
# Captured 2026-11-23 after the IA redesign (dark mode, iPhone 17 Pro Max sim, a
# `sandbox --profile rich --llm scripted --lan` household); the camera and faces shots on
# 2026-12-10 the same way, the camera fed a generated porch picture and the faces generated
# people (no real house or person). Play takes the first 8 (PLAY_SHOTS); the last two are App
# Store only. The App Store takes 10: rooms, routine-edit and settings-household made room.
SHOTS = [
    "home.png",
    "camera-live.png",
    "faces.png",
    "camera-areas.png",
    "household.png",
    "devices.png",
    "routines.png",
    "inbox.png",
    "nav-pantry.png",
    "auth-landing.png",
]

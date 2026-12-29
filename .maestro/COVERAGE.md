# Mobile E2E coverage: screen → flow

What the Maestro flows in this directory cover, screen by screen, and why a screen has no
flow. The coverage gate (#148) reads this table: a screen is **covered** (a flow), **not
tested** (with the reason and who decided), or **later** (another E2E piece). One row per
screen in `src/screens/`; a sub-part of a screen gets its own row when its status differs.

Status words: `flow`, `not tested`, `later`, `skip` (a flow exists but is tagged skip; the
reason is in its `properties.skip_reason`).

| Screen (src/screens/) | Status | Flow / reason |
|---|---|---|
| Auth/LandingScreen | flow | every flow (subflows/login-as.yaml), register.yaml, welcome.yaml (the three ways in, Advanced) |
| Auth/QrSignInScreen: a sign-in link with an unknown code | flow | welcome.yaml |
| Auth/QrSignInScreen: signing in with a real code | skip | qr-signin-code.yaml: needs AUTH_URL from the runner |
| Auth/QrSignInScreen: the camera scanner | not tested | the headless emulator has no camera to point at a code (camera stays manual: user, 2026-10-17) |
| Auth/LoginScreen | flow | every flow (subflows/login-as.yaml); bad login: register.yaml |
| Auth/RegisterScreen | flow | register.yaml (form checks, invite), household-members.yaml |
| Auth/ForcePasswordChangeScreen | skip | force-password-change.yaml: needs AUTH_URL from the runner |
| Settings/SettingsScreen: Settings (profile, Notifications, Read replies out loud, Accounts, Your voice, Home and people, Help; Advanced: Server, Appearance, Home opens to, Call details, Delete account), Households, Smart home | flow | settings.yaml |
| Household/HouseholdHomeScreen: switcher, tiles, This home rows | flow | settings.yaml, household-edit.yaml, household-members.yaml, signal-automations.yaml, nodes.yaml |
| Household/HouseholdHomeScreen: greeting and Get more out of Jarvis (count, Connect, the voice item, Hide for now) | flow | household-checklist.yaml |
| Settings/SettingsScreen: Sign in with Face ID (biometric login) | not tested | biometrics stay manual (user, 2026-10-17); biometric-login.yaml is skipped |
| Settings/SettingsScreen: Log Out (and staying logged out after a relaunch) | flow | auth-logout.yaml |
| Settings/SettingsScreen: each seeded role's household and role | flow | auth-roles.yaml |
| Settings/SettingsScreen: Delete Account | flow | subflows/delete-account.yaml (throwaway accounts only) |
| Settings/HouseholdEditScreen: name, place, voice, web search, memory sections (no longer linked: Your home and Privacy replace them) | not tested | unreachable from the Household tab since simple setup 4d |
| Household/PeopleScreen: people in plain words, Edit (Guest end date and scopes, Child, Power User), invite, Advanced fold | flow | household-members.yaml, household-member-view.yaml, household-edit.yaml |
| Household/PeopleScreen: the new invite's QR (jarvis://join) | flow | household-members.yaml (subflows/register-invited.yaml) |
| Settings/YourHomeScreen: house rules watches and errand-autonomy switches | flow | household-watches-errands.yaml (admin toggles), household-member-view.yaml (read only) |
| Settings/PrivacyScreen: pantry switch | not tested | packages (user, 2026-10-17) |
| Settings/HouseholdEditScreen: home presence (location) | not tested | needs a location fix; not in this piece |
| Settings/SignalAutomationsScreen | flow | signal-automations.yaml |
| Settings/VoiceProfileScreen: Your voice (Sentence 1 of 3, Recording on, Advanced: samples; no recording) | flow | voice-profile.yaml; recording is the voice lane's |
| Settings/IntegrationAuthScreen | later | not in piece 6 |
| Nodes/NodeListScreen | flow | nodes.yaml |
| Nodes/NodeDetailScreen: status, cards, key banner, key fingerprint | flow | nodes.yaml |
| Nodes/NodeSubScreens: NodeHardware (Hardware & upkeep) | flow | nodes.yaml |
| Nodes/NodeSubScreens: NodePackages | not tested | packages (user, 2026-10-17) |
| Nodes/NodeDetailScreen: rename | not tested | the app has no node rename |
| Nodes/HardwareTab | flow | nodes.yaml (when the node is not a docker install) |
| Nodes/NodeSettingsScreen | flow | nodes.yaml (the "key required" state; loaded settings need a live node) |
| Nodes/NodeFixScreen (Help me fix it: the light check; the report is the Jest flow nodeFixFlow) | flow | node-fix.yaml |
| Nodes/AddComputerScreen, FastPathInspectScreen | later | not in piece 6 |
| Memories/MemoriesListScreen, MemoriesEditScreen | flow | memories.yaml |
| Household/OtherAppsScreen (Use Jarvis in other apps: Connectors and AccessTokens routes) | flow | connectors.yaml, access-tokens.yaml, simple-setup-screens.yaml |
| Household/ConnectorsScreen (ConnectorsSection, part of OtherAppsScreen) | flow | connectors.yaml |
| Household/AccessTokensScreen (AccessTokensSection, part of OtherAppsScreen) | flow | access-tokens.yaml |
| Settings/PrivacyScreen | flow | simple-setup-screens.yaml, household-edit.yaml, memories.yaml |
| Settings/YourHomeScreen: the house rules list (components/HouseRules) | flow | household-house-rules.yaml (add, edit, remove), household-member-view.yaml (read only) |
| Settings/YourHomeScreen: name, place, voice, house rules, Notifications | flow | simple-setup-screens.yaml, household-edit.yaml, household-member-view.yaml, household-watches-errands.yaml |
| Settings/AccountsScreen: list | flow | simple-setup-screens.yaml |
| Settings/AccountsScreen: no Spotify row (it signs in on its add-on's page), "Used for" | flow | simple-setup-screens.yaml (no Spotify); "Used for" needs an installed add-on using a sign-in: Jest AccountsScreen.test.tsx |
| Addons/AddonSetupScreen: an add-on's Secrets page (Passwords and keys, Choices, the node key's words, sealed Save, the node's check, "(Set)" when opened again) | flow | addon-setup.yaml, against jarvis-server's e2e/web/fixtures/addon-node (a real node key and store). Tagged skip in `scripts/e2e mobile` until that lane starts the fixture and passes ADDON_NODE_ID; Sign in and a changed node key: Jest AddonSetupScreen.test.tsx, sealing: api/addonSetupApi.test.ts (the golden key) |
| Settings/AccountsScreen: Google/Microsoft "coming soon" row, Advanced > Use your own Microsoft app (admin), then "Continue with Microsoft" | flow | accounts-set-up.yaml (the built-in "Continue with" state and the member view: Jest AccountsScreen.test.tsx) |
| Settings/AccountsScreen: a real Google or Microsoft sign-in | not tested | needs the user's own account (real_account) |
| Settings/AccountsScreen: after Link, "Use your <account> account with:" (Install, On, Ask an admin, Not now) | not tested | needs a finished Google or Microsoft sign-in, which the emulator can't fake (no stubbed provider page); Jest AccountsScreen.test.tsx covers it |
| Connect/ConnectScreens: ConnectPick, ConnectAccount (Google), ConnectApple, ConnectOther (lookup, Advanced) | flow | connect-inbox.yaml, household-checklist.yaml |
| Connect/ConnectScreens: a real sign-in, a real app password and saving to the add-ons | not tested | needs the user's own account (real_account); saving: Jest flow connectFlow |
| Settings/UpdatesHealthScreen | flow | simple-setup-screens.yaml |
| Household/CheckinScreen | flow | checkin.yaml |
| Phonebook/PhonebookListScreen, PhonebookEditScreen | flow | phonebook.yaml |
| Phonebook/PhonebookImportScreen (Import from your contacts) | flow | phonebook-import.yaml (permission granted, empty address book); picking and saving: Jest |
| CallContext/CallContextListScreen, CallContextEditScreen | flow | call-context.yaml |
| Store/StoreBrowseScreen | not tested | packages (user, 2026-10-17) |
| Store/StoreDetailScreen | not tested | packages (user, 2026-10-17) |
| Store/InstallProgressScreen | not tested | packages (user, 2026-10-17) |
| Store/TestInstallScreen | not tested | packages (user, 2026-10-17) |
| Home/HomeScreen: quick-open deep links (deepLinks.ts) | flow | deep-links.yaml (com.jarvis.app://chat, open, stt; the Google OAuth redirect scheme returns to the app) |
| Home/HomeScreen: Universal Link (https://docs.jarvisautomation.dev/app/...) | not tested | iOS-only entry point; Android has no App Link for it |
| Home/HomeScreen: chat (send, scripted reply) | flow | home-chat.yaml |
| Home/HomeRootScreen + BoardsScreen: Boards preference, Favorites, ★, new board, Arrange, robot → chat | flow | home-boards.yaml |
| Home/HomeScreen: chat tool calls (control_device, set_timer, shopping_list add) | flow | home-chat-tools.yaml (the sandbox's node is not running, so the reply is the scripted "node is offline" one: the call reached node dispatch) |
| Devices/DevicesScreen, Routines list, Pantry tab (they open and show seeded data) | flow | nav-tabs.yaml |
| Devices/DevicesScreen: open a device, the Rooms button | flow | devices.yaml |
| Devices/DevicesScreen: Jarvis speakers by room (offline sentence); Devices/SpeakerScreen: status, Test sound, room and Change dialog, Advanced → full settings | flow | speaker.yaml (nothing saved; the volume and the test sound need a live speaker, SpeakerScreen.test.tsx drives them) |
| AddDevice/AddDeviceScreen: the choices, Add it by hand; SmartHomeScreen, CameraAddScreen, SpeakerFoundScreen open | flow | add-device.yaml (nothing is added: that needs a live node or speaker; addDeviceFlow.test.tsx drives it) |
| AddDevice/SpeakerRoomScreen, SmartHomeRoomsScreen | not tested | need a live speaker or node; addDeviceFlow.test.tsx covers them |
| AddDevice/AddDeviceScreen: Advanced, Scan with a node | flow | devices.yaml (the scan ends: results, an error with Retry, or "No node is online"; importing needs a device to discover, no item filed yet) |
| Devices/DeviceEditScreen: name and details, save and delete buttons | flow | devices.yaml (opens a seeded device and goes back; nothing saved) |
| Devices/DeviceEditScreen: light on/off (LightControl) | skip | devices-light-toggle.yaml: needs the fake Home Assistant (#154) |
| Devices/RoomManagementScreen: floors, Arrange (add, rename, remove a room) | flow | devices.yaml |
| Devices/RoomDetailScreen | not tested | needs live device state for All on / off; jest covers it |
| Devices/ExternalDeviceDetailScreen | later | needs the fake Home Assistant (#154) |
| Routines/RoutineEditScreen: create, add a trigger phrase, delete | flow | routines.yaml, simple-routines.yaml (Simple instructions, mode switching and inactive-content persistence; free-text step: the command catalog needs the node's key) |
| Routines/RoutineEditScreen: command catalog, schedule | later | needs a node with its key (piece 7) |
| Routines/RoutineListScreen: run now, swipe delete | later | run now needs a live node; delete is covered from the editor (routines.yaml) |
| Inbox/InboxListScreen | flow | inbox.yaml, inbox-suggestion.yaml (opens from Home's inbox button, items picked by title) |
| Inbox/InboxListScreen: select mode, bulk read and delete, swipe delete | later | changes the seeded items the other Inbox flows open (no item filed yet) |
| Inbox/InboxDetailScreen | flow | inbox.yaml (deep research: markdown body, sources), inbox-suggestion.yaml (server-plane buttons) |
| Inbox/InboxCallbackResultScreen | flow | inbox-suggestion.yaml ("Never suggest this" → the server's answer) |
| Inbox/SuppressedSuggestionsScreen | flow | inbox-suggestion.yaml (lists the new suppression, un-blocks it) |
| Inbox/InteractiveListScreen | flow | inbox.yaml (rows and the "Add {n}" count; the actions need a live node) |
| Inbox/AdapterDeployedScreen | flow | inbox.yaml (details; Revert calls the adapters API jarvisd does not serve) |
| Inbox/AdapterProposalScreen, AdapterProposalDetailScreen | not tested | no seeded item: the screen loads /api/v0/adapters/proposals, which jarvisd does not serve (the LoRA pipeline is cut; jarvis-server #457) |
| Inbox/WebViewPickerScreen | later | opened from an interactive_list row action with a start_url; the seed has none (no item filed yet) |
| Schedules/ScheduleListScreen | flow | schedules.yaml |
| Tasks/TasksScreen (Jobs Jarvis does on its own) | flow | tasks.yaml |
| Errands/ErrandsScreen: empty state, the box drafts in chat (rows: ErrandsScreen.test.tsx) | flow | errands.yaml |
| Alarms/AlarmsScreen: opens from Home, an unreachable speaker's line, + New, Or just say it (rows, switch, edit, delete, + New's speaker pick: AlarmsScreen.test.tsx) | flow | alarms.yaml |
| Home/HomeScreen: New conversation empties the chat, History button, Tasks' Edit draft | flow | tasks.yaml |
| Chat/ChatHistoryScreen, Chat/ConversationScreen: History list, read-only conversation, Continue | flow | tasks.yaml |
| Provisioning/*, ImportKey/ImportKeyScreen | skip | provisioning-devmode-happy-path.yaml, k2-crypto-roundtrip.yaml: need a dev-client build and the fake node (piece 7) |
| SmartHome/*, CommandData/* | later | not in piece 6 |
| Camera (Devices/CameraViewScreen, QR scan) | not tested | camera stays manual (user, 2026-10-17) |

# Quintyne Realty inc administration frontend

React + Vite frontend for `D:\Dev\quintynerealty\back`.

## Run locally on Windows

Use two PowerShell terminals. These commands assume the repositories are in `D:\Dev\quintynerealty\back` and `D:\Dev\quintynerealty\front`. Adjust the paths if needed. Install Python 3.12, Node.js 22.12+ with npm, and start MongoDB locally or use a development Atlas database.

### First-time backend setup

Follow [First-time backend setup](https://github.com/RachadQ/quintynerealty-back#first-time-backend-setup) to install the Python dependencies and configure `back/.env` for local access. Use the same host, `127.0.0.1`, for both services so the browser sends session cookies correctly.

### Terminal 1 - start the API

```powershell
Set-Location D:\Dev\quintynerealty\back
.\.venv\Scripts\python.exe -m uvicorn server:app --host 127.0.0.1 --port 8002 --reload
```

Leave this terminal running. Open [API health](http://127.0.0.1:8002/health) and check for `"database": "connected"`. If it fails, check MongoDB and the database name in `MONGODB_URI`.

### Terminal 2 - start the frontend

```powershell
Set-Location D:\Dev\quintynerealty\front
if (!(Test-Path .env)) { Copy-Item .env.example .env }
npm.cmd ci
```

Set these values in `front/.env` before starting Vite.

```dotenv
VITE_API_URL=http://127.0.0.1:8002
VITE_AUTH_MODE=bypass
```

```powershell
npm.cmd run dev
```

Open [Quintyne Realty](http://127.0.0.1:5174) and select **Sign in as Local Developer**. For Google sign-in, configure the backend Google OAuth client and an active user instead.

### Start again

With MongoDB running, repeat the two `Set-Location` commands in separate terminals and run the Uvicorn and `npm.cmd run dev` commands above. Repeat dependency installation when the requirements or lockfile change. Press **Ctrl+C** in each terminal to stop the servers.

The frontend also includes receipt screenshot capture, automatic OCR review, Google Drive links, business activity filters, and weekly/monthly/yearly profit-and-loss reports. See the backend README for Drive service-account setup. Non-super-admin roles need the appropriate `RECEIPTS_*` permissions.

## Business receipts

Receipts is the main screen. Upload receipt images or PDFs, review and correct OCR, choose a business / industry type, and explicitly confirm the upload. Supported types are vending machines, third-party sales, rentals, and other. Business type is separate from expense category and income/expense classification.

Search and filter receipts by business type. Open a receipt to review its original file and change its business type with `RECEIPTS_UPDATE`. Financial reports can be filtered by the same types. Older receipts without a business type appear under Other.

Gas & vehicles is a separate screen. Jobs, quotes, drawings, and RFI functionality have been removed from the interface and backend endpoints. Existing records and files are retained.


## HST tracking

Receipts store an optional `hst_amount`, separate from the tax-inclusive receipt total. OCR suggests explicitly labelled HST amounts for user review; no tax is inferred from a rate or total. Enter 0 when no HST was charged, and leave unknown amounts blank. Existing receipts can be updated in Receipt details. Financial reports total CAD HST paid on expenses and HST collected on income separately, using the selected year and business activity, and count expense receipts missing HST. These totals support review; they do not determine input tax credit eligibility. Original receipts remain available.


Annual vehicle kilometres are calculated from non-deleted trips dated in the current calendar year, and update after logging a trip. Trips can be business or personal; older trips without a purpose are treated as business. The insurance business-use percentage uses logged business kilometres divided by all logged kilometres. Insurance estimates assume twelve months at the saved monthly cost and a complete driving log. Historical manually entered annual totals are retained in storage but no longer used for this calculation.


Gas receipt usage is automatic FIFO per vehicle: receipt date first, upload time to break ties. Trips are allocated chronologically and can consume fuel across multiple receipts. Existing trip distances are included regardless of their old manual receipt selection; stored history is retained. Exhausted receipts have zero remaining litres. Fuel used beyond recorded purchases remains visible in the vehicle overdrawn warning and is allocated when another receipt is added.


Super administrators can connect personal OneDrive from the Receipts screen. Select **Connect OneDrive**, sign in to Microsoft, and approve file access. Once connected, new receipt uploads are stored under `Quintyne Realty/<year>/<category>/<MM - Month>` in OneDrive. Existing files keep their original storage location. See the backend README for Microsoft app registration and callback settings.

OneDrive year and month folders use the reviewed receipt date, not the upload date. For example, a gas receipt dated October 12, 2026 is stored under `Quintyne Realty/2026/Gas/10 - October`. Missing folders are created automatically during upload; existing files are not moved.


## OneDrive trip spreadsheet

Each saved trip updates one app-managed `Trip Log <year>.csv` spreadsheet in `Quintyne Realty/<year>`. CSV opens in Excel. The log includes all non-deleted trips across vehicles and months for that calendar year, with date, vehicle, business/personal type, From, To, kilometres, estimated litres used, notes, and a stable trip ID. The first upload uses a temporary unique filename, then renames the managed file to `Trip Log <year>.csv`. Existing name conflicts are reported without overwriting another file. Later updates reuse the same OneDrive file ID.

The spreadsheet is rebuilt from saved trip records, so retries do not duplicate rows. It is a generated report; make corrections in the app because later syncs replace its contents. If OneDrive is disconnected or an update fails, the trip remains saved and the form shows a retry action. `POST /vehicles/{vehicle_id}/trips/{trip_id}/sync-spreadsheet` retries without creating another trip. Concurrent updates use a shared MongoDB lease. Receipt folders remain organized by year/category/month; each annual trip log stays directly in its year folder.


## Frontend deployment API URL

In Vercel, set `VITE_API_URL` to the backend HTTPS origin for the relevant Production/Preview environment, then redeploy the frontend. Vite embeds this value during the build. The frontend catch-all rewrite serves the app UI and does not proxy backend APIs. Leaving the production API URL unset used to request `/auth/bootstrap` from the frontend, receive `index.html`, and crash while reading `session.user.full_name`. Missing settings and invalid API/session responses now show a visible error instead.


The login screen uses the Google Identity Services flow from Devante. The backend verifies the credential and requires an existing active user account. Microsoft sign-in is used for connecting OneDrive storage only. Set `GOOGLE_OAUTH_CLIENT_ID` in the backend Vercel project and authorize the frontend origin in Google Cloud. Use secure SameSite=None cookies for the separate Vercel frontend/API hosts; CSRF tokens are returned by the backend rather than read from another origin's cookies.


Google popup sign-in uses `Cross-Origin-Opener-Policy: same-origin-allow-popups` and `Referrer-Policy: strict-origin-when-cross-origin`. Vercel headers are configured explicitly in `vercel.json`; the `_headers` file covers hosts that support that format and permits Google Identity Services scripts, styles, and frames. Vite development and preview use the same popup policy. Redeploy the frontend for header changes to take effect. Popup policy warnings alone do not confirm a login failure: verify POST `/auth/google` and the following bootstrap request.


### Google Maps and address autocomplete

Create a Google Maps Platform project with billing, and enable Maps JavaScript
API, Places API (New), and Geocoding API. Create a browser API key restricted to
those APIs and your website referrers (including http://127.0.0.1:5174/* for local
use). Set GOOGLE_MAPS_API_KEY in the frontend .env and deployment environment,
then rebuild. This is a browser-visible key; never use an unrestricted server key.

Vending maps and manual pin placement use Leaflet with OpenStreetMap streets and Esri satellite/dark layers, matching the real estate location explorer. The world map, saved machine pins, machine details, and map style controls work without a Google key. Shared address inputs
use Places Autocomplete (New) sessions and retrieve formatted address and location
on selection. Street numbers and postal codes are retained. An unselected address
is geocoded through Google in the browser when saving; failed lookup still permits
saving the entered address without a fabricated pin. No backend Maps key is needed.
Without the key, address search uses the existing backend lookup; the world map and saved pins remain available. A live Google verification requires a configured key and enabled billing.
Setup: https://developers.google.com/maps/get-started
Keys: https://console.cloud.google.com/apis/credentials

# src

## `src/api.js`

- L1 `apiOrigin`
- L12 `API_URL`
- `getCsrfToken` coalesces same-account refreshes. `queueReceiptPreview` sends PDFs directly and images as multipart.
- L31 `sanitizeExternalUrls`
- L46 `sendUpload`
- `api` retries once only on explicit pre-handler CSRF_INVALID, never on permission or network errors.

## `src/App.jsx`

- L15 `NAV`
- L27 `ALL_PERMISSIONS`
- L33 `initials`
- L34 `fmtDate`
- L40 `loadGoogleIdentityScript`
- L56 `initializeGoogleIdentity`
- L67 `Login`
- L129 `Modal`
- L138 `UserForm`
- L152 `RoleForm`
- L164 `CATEGORIES`
- L169 `DropZone`
- `startBackgroundReceipts` pauses further batches on 403, keeps blocked files available for retry in this tab and returns per-file errors for the upload dialog. `queueReceiptJob` updates Pending Reviews without replacing the active file.
- `UploadForm.retryPreview` reuses the stored preview or retries an unqueued file. `runPreview` shares polling with initial upload. Failed rows offer individual re-extraction and `ReceiptProgress` displays retry errors.
- `UploadForm` keeps the document on the right and scrolls review fields on the left at 1000px and wider. It uses ReceiptItems for manual entries, fresh uploads and pending reviews. CadConfirmation collects the posted CAD total. For itemized purchases cadPurchase uses the reviewed HST, rate and selected items. It shows the detected currency separately from corrections and submits reviewed items on confirmation.
- L544 `App`
- `App` synchronizes the collapsible `reportMenu` with the report switch. `Reports` shares year and business filters across Summary and Entries.

## `src/ReportEntries.jsx`
- `ReportEntries` paginates saved entries after search, date, category, transaction and total filters, opens ReceiptDetails and refreshes after edits.
- L722 `categoryLabel`
- L723 `money`
- L725 `canFrom`
- L726 `Empty`
- L727 `Overview`

## `src/businessActivities.js`

- L1 `BUSINESS_ACTIVITIES`
- `BusinessTypes.jsx` provides useBusinessTypes, businessActivityLabel and BusinessTypeField for shared choices and admin creation.
- `normalizeBusinessActivity` preserves registered custom IDs.

## `src/GasVehicles.jsx`

- L7 `vehicleCatalogCache`
- `GasVehicles` separates vehicle and trip entry from admin-only default, insurance, bookmark and sync changes.

## `src/TripHistory.jsx`

- `TripHistory` pages logged trips by inclusive date range and refreshes vehicle totals.
- `TripEditor` updates an existing trip with its last modification timestamp.

## `src/googleMaps.js`

- L2 `googleMapsConfigured`
- L4 `loadGoogleMaps`
- L20 `geocodeGoogleAddress`

## `src/index.css`

Search this file directly for the relevant selector or entry point.

## `src/LocationMap.jsx`

- L6 `WORLD`
- L7 `hasPoint`
- L9 `layers`
- L15 `LocationMap`

## `src/machineDirections.js`

- L2 `machineDirectionsUrl`

## `src/main.jsx`

Search this file directly for the relevant selector or entry point.

## `src/PlaceInput.jsx`

- L5 `placeSuggestionCache`
- L7 `addressText`
- L14 `googleSuggestion`
- L21 `PlaceInput`

## `src/ReceiptCategory.jsx`

ReceiptCategory loads shared choices and creates a category without submitting the receipt.

## `src/ReceiptItems.jsx`

Shows how receipt codes, prices or AI identified exempt lines, editable business HST and a reset to percentage calculation.

- L6 `pending`
- L8 `waitForReview`
- `receiptCurrencies`, `TotalEditor` and `ReceiptItems` handle itemized price, currency and tax corrections.

## `src/receiptMath.js`

- `correctBusinessTotal` allocates an edited gross amount to selected lines and HST.

Verified receipt HST applies only to the unchanged full selection. Manual HST takes priority.

Blank hst_override uses automatic HST. Zero is an explicit override.

- L1 `reviewReceipt`
- L10 `totals`
- L24 `itemPayload`

## `src/ReceiptsView.jsx`

- `usePreviewDeletion` confirms and deletes temporary receipts from the list and upload form. It checks for stale rows on delete conflicts.

- L8 `money`
- L9 `date`
- L10 `category`
- `ReceiptsView` labels employee results My receipts and paginates filtered saved receipts in groups of 10, independently of pending reviews.
- `ReceiptDetails` edits vendor names with autocomplete, dates and subtotals for super admins, skips file requests for manual entries and is shared by receipts and report entries. Report edits include category, date, transaction type and non-itemized amounts.

## `src/session.js`

- L1 `validateSession`

## `src/VendingStockReview.jsx`

- VendingStockReview and StockLine show pending, confirmed and rejected receipt items to super admins. External lookup runs only on request. Use in pricing pre-fills the form without saving.

## `src/VendingProducts.jsx`

Product pricing calculator and saved product library. `src/vendingPricing.js` converts form values into cents and basis points and calculates prices and margins.

## `src/VendingMachines.jsx`

- App navigation requires RECEIPTS_READ_ALL for reports and exposes vending with RECEIPTS_READ. canFrom allows Employee entry via RECEIPTS_CREATE and reserves saved changes for super admins.

- L8 `blank`
- L9 `hasPoint`
- L11 `VendingMachines`
## `src/useTripRoute.js`

- L5 `resolvePoint`
- L14 `useTripRoute`

## `src/ReceiptProgress.jsx`

useReceiptActivity checks for changes across devices and mergePreviews retains local uploads.

- L4 `labels`
- L17 `LoadingIndicator`
- L21 `ReceiptProgress`
- L47 `useReceiptProgress`

## `src/VendorInput.jsx`

- L3 `normalize`
- L5 `vendorHistory`
- L17 `VendorInput`

## `src/ReceiptImage.jsx`

- `ReceiptImage` loads local or authenticated files. `ReceiptViewer` supports inline width fitting, zoom, page navigation and a full-page dialog. `trimPage` removes outer white margins from inline PDF canvases only. `PdfPage` renders pages via src/pdfReader.js.
- UploadForm accepts an optional memo and requires explicit business activity and category selections for each upload and reviews purchase_kind, invoice_number and currency. ReceiptsView displays saved invoice numbers.

- CadCharge.jsx (CadConfirmation and CadCharge) and receiptMath.cadPurchase split actual CAD charges for UploadForm and ReceiptDetails.

## `src/VendorField.jsx`

- `VendorHistory` supplies the current receipt list to `VendorField` in UploadForm and ReceiptDetails. `vendorNames` deduplicates visible names and includes Meta. Selection changes only the vendor.

## src/Cleaning.jsx
App sectionMenu exposes Airbnb in desktop and bottom navigation with Cleaning and Inventory requests. Overview moves to More when needed. Cleaning loads houses, active tickets and completed visits. CleaningTeam selects optional teammates at start. start opens or resumes the shared snapshot and refreshes active team progress every eight seconds. toggle persists each checkbox and Checklist shows authorized timestamps. HouseEditor creates room templates for super admins. Checklist submits with CLEANING_SUBMIT or displays completed visits with CLEANING_REVIEW.
HouseEditor links bedrooms to washrooms by room index. PhotoUpload sends room references or visit photos to OneDrive. RoomPhoto loads protected images on demand.
HouseEditor saves name-only houses and preloads saved rooms for PATCH edits. Cleaning hides empty houses from cleaners and uses visit checklist snapshots for history.
TaskListEditor stores General tasks once per ticket in general_tasks, separate from tasks repeated by room, room type or entire house. hasChecklist includes general-only houses. Checklist renders general items first. TaskItems edits optional steps. savedTask keeps plain strings for simple tasks. checklistSize and Checklist count each grouped item as one checkbox. HouseEditor stores type tasks first in each matching room and restores their scope via type_task_count. HouseEditor stores shared_tasks and individual room tasks separately. checklistTasks combines both per room for completion and review.
HouseEditor records optional floor labels. roomLabel includes the floor in room lists, linked rooms and checklists.
roomTypeSummary displays counts by room type with distinct separators in the house list.
ReferencePhotoField previews a file for each room in HouseEditor. Edit-house image previews preload originals after their thumbnails, and the X control clears saved or selected room photos. sendRoomPhoto uploads each selection after house persistence, retaining pending files on partial failure.
RoomTypePicker registers custom types immediately via POST /cleaning/room-types. Cleaning loads shared names on refresh and HouseEditor also includes types from existing rooms.
ReferencePhotoField starts each room above its name, showing the selected preview or the saved RoomPhoto opened by default.
RoomSection starts collapsed in HouseEditor and Checklist. linkedRooms shows both directions of bedroom and washroom links with floors in the summary. useRoomImage loads protected thumbnails first, then preloads originals for edit-house rooms; checklist originals load when expanded. ReferencePhotoField updates the thumbnail while editing.
ReferencePhotoField accepts one dropped or picked JPEG, PNG or WebP per room through the same native input.
photoAccept and isRoomPhoto allow JPG extensions and browser MIME aliases for room photos. The API verifies image bytes.

## src/roomPhoto.js
ThumbnailCache holds at most 100 thumbnail requests for five minutes per account and permission set. useRoomImage releases object URLs and aborts closed full-size previews. sendRoomPhoto sends original bytes.

## src/RoomUploads.jsx
RoomUploadStatus shows background house and photo progress, retry and discard. Successful saves show a three-second toast timed by useRoomUploads.

## src/roomUploadQueue.js
App runs useRoomUploads for super admins across views. enqueueHouse captures validated edits and files in an owner-specific IndexedDB job. deliver saves the house and replaces its queued draft with per-room uploads. sendRoomPhoto also supports direct visit uploads.

## src/InventoryRequests.jsx
InventoryRequests lists pending and supplied items, scoped by Airbnb permissions. RequestForm submits house, room, item, quantity and notes. Super admins can mark items supplied.
RoomTypePicker lets super admins edit or remove any option via the pencil beside the dropdown or Manage room types. Cleaning.changeType preserves stable built-in codes and register can restore retired defaults.
Cleaning.jsx roomTypeSummary groups rooms by type on house cards and leaves checklist room labels intact.

## src/changeEvents.js and src/liveUpdates.js
api.js tracks pending writes and calls saved after successful mutations. useLiveQuery updates visible collections on saved events, focus, reconnection and periodic reads. ReceiptProgress subscribes its existing activity checks to receipt changes.

## src/useRelease.js
useRelease checks public release metadata and defers reload while editing or uploading. App restores the authorized section using releaseView.

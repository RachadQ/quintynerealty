# Project structure

- `src/main.jsx` mounts React. `src/App.jsx` coordinates authentication, navigation, receipt uploads, reports and shared dialogs.
- `src/ReceiptsView.jsx` lists receipts and tracks queued uploads. `src/ReceiptItems.jsx` renders the shared editor. `src/receiptMath.js` computes totals and builds item payloads.
- `src/GasVehicles.jsx` handles vehicles and trips. `src/VendingMachines.jsx` uses the map and place components.
- `src/api.js` owns network requests. `src/session.js` handles session validation. `src/index.css` holds shared responsive styles.
- Keep feature components and helpers alongside their peers in `src/`. Build output in `dist/` is generated.

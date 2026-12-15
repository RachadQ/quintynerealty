# Receipt workflow

- Keep item prices before tax. Discounts are negative. Include only business lines in the saved total and apply HST once to the taxable subtotal. The rate field `hst_rate_bps` uses basis points (1300 means 13%). Preserve zero, unknown and exempt values.
- Check both direct confirmation and confirmation from a saved preview. Preserve the original receipt total, manual entry and explicit review.
- Exercise add, remove, exclude, exempt, rounding, saved edits and mismatched totals. Simulate disconnection, retry, reconnection, duplicate delivery and deletion without writing customer data.

Keep calculations outside JSX. Use the same editor for new and saved receipts. Clear review confirmation when inputs change. Show loading, empty, error and queued states. Clean up timers, object URLs and stale requests on unmount. Keep sync controls permission-aware.

Check responsive layouts at 360 by 800 and 390 by 844 as well as desktop. Verify keyboard navigation, mobile scrolling and the sticky confirmation action.

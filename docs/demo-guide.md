# Reviewer walkthrough and recording script

**Target 6:30.** No duration was found in the supplied pack. Record the application window at 1920 × 1080, 30 fps, with a close microphone, captions and no music. Disable notifications, autofill overlays and browser extensions. Crop out tabs, URL queries and desktop chrome. Sign in before capture. Never film login, credentials, developer tools, platform settings, raw logs, private fixtures or payment URLs. Preview the whole export for leakage. Use the hosted dashboard first and cut to the [local demo](../README.md#safe-local-demo) for repeatable mock actions. Label both synthetic. Never reset the cloud database.

Use the left navigation after login. Direct page reloads can require sign-in. Local instructions assume a fresh demo process at http://127.0.0.1:5173. Search by the synthetic AWBs below. Open a conversation if needed. Do each flow once on a separate shipment. Pause for each server reply. If tomorrow is Sunday, substitute an allowed explicit ISO date in the next three days and rehearse again. Never approve a different proposal. The narration below is intended to accompany live typing and pauses.

## 0:00–0:45 | Why recovery is time-sensitive

Show the [brief summary](discovery-summary.md), then the [hosted dashboard](https://dellivery-ndr-rescue-production-5d215ad8.up.railway.app/dashboard). Highlight the simulation banner.

> A customer missed the courier. By the time someone calls, the parcel may already be on its way back. The desk described forty people calling from spreadsheets and reaching about thirty-five percent of customers. Each return costs the brand roughly a hundred and fifty to two hundred rupees. A missed delivery can mean three very different things. The customer may need a different time, a better address or a way to pay online. The pilot asks what went wrong, checks the proposed change with the customer and gives an operator control when the answer is unclear.

## 0:45–1:25 | Follow one failed attempt

Show [architecture](../ARCHITECTURE.md) and trace feed → SQLite → conversation → confirmation → writer → audit. Return to /dashboard.

> The integration polls every page because a webhook can go missing. SQLite keeps shipment identity and the conversation state together. A new event can queue a first message, with one reminder for silence before handoff. Familiar phrases follow deterministic rules. For harder language the controlled integration can classify a protected message using Gemini. The model cannot book a courier. Server-side rules validate details, ask for confirmation and control the write. Here on Railway, messaging and shipment changes are simulated and the model is disabled.

## 1:25–2:05 | Inspect the desk

Open /shipments, choose Resolved, inspect a row, click Open inbox and show the timeline in /inbox. Open /brands read-only. Read the current numbers if they changed.

> At verification, the dashboard had 126 synthetic events. Of 110 conversations with outreach, 102 had a response, which explains the 92.7 percent shown here. Filtering by resolved returned the same 66 as the dashboard. I can open this shipment and follow the customer's request through confirmation to the recorded action. The desk can also inspect policies by brand. These totals describe our seeded workflow. A scheduled second attempt still needs a delivery result before we could count a recovered order.

## 2:05–2:55 | Reschedule in two languages

Switch to local /simulator. Select DLV74002220. Send **tomorrow morning**. Point out Awaiting confirmation, then send **yes**. Switch to DLV74002224. Send **நாளை காலை டெலிவரி செய்யுங்கள்** and then **yes** after checking the date and morning slot. Show each resolution.

> Here the customer asks for tomorrow morning. Watch the state before I say yes. The proposal is visible and nothing is booked yet. The system uses India time, excludes Sundays and allows only today through three days ahead. Now I confirm. That creates a simulated reattempt. On a separate conversation the customer asks in Tamil for delivery tomorrow morning. I check the date and slot again before confirming. The language changes, but the customer still controls whether the courier instruction goes ahead.

## 2:55–3:45 | Address and prepaid

In /simulator use DLV74002223. Send **address change karna hai**, then **Flat 1, near Example, 111111**, then **haan**. Show collection, proposal and resolution. For DLV74002222 send **pay online**, then **yes**. Crop the link area before showing the result.

> This customer switches to Hinglish. Saying they want a new address is not enough. The agent collects the missing details, including a landmark and pincode, checks serviceability with the simulated transport and reads the change back. Only after haan does it update the shipment. This next customer wants to pay online. The mock result is prepaid pending. There is no discount and no evidence of funds received. The real TMS may send a payment link, which is why we deliberately kept this test offline.

## 3:45–4:40 | STOP and operator control

On DLV74002221 send **STOP**, then **yes** only if the UI permits. Show opted out and no follow-up. On DLV74002219 send **talk to a human**. In /inbox search that AWB, click Take over, send **I can review this delivery with you.** Click Release to AI. Show history and timeline.

> STOP takes priority over a pending conversation. It records suppression immediately without asking the person to confirm. In rehearsal the first STOP received one acknowledgment and another message received nothing. External opt-out synchronization remains unverified. Now a different customer asks for a human. I can see the escalation, take control, and reply from the desk. The operator message stays in history. Releasing the conversation returns control to the agent. We also verified on Railway that the message and these timeline entries survived a container restart.

## 4:40–5:25 | Explain reliability

Open /audit, correlate the reattempt with its shipment and point out attempts and outcome. Show the [sandbox evidence](phase98.md) table only.

> A retry after a lost response can accidentally book two couriers. This writer persists an idempotency key, reuses it for the same action and checks shipment state when the outcome is uncertain. Unresolved cases go to review. The client spaces work below the sandbox ceiling and backs off on transient failures. Tenant-scoped storage separates evaluator records from the desk. We protect customer details before classification and encrypt sensitive fields. These audit rows are simulated. Separately, the sandbox confirmed reattempt, address correction and return to origin by read-back and timeline.

## 5:25–6:30 | Evidence, impact and decision

Show [independent results](phase977.md), then /dashboard and the [health response](https://dellivery-ndr-rescue-production-5d215ad8.up.railway.app/health). End on the three pilot targets.

> The regression baseline is 445 automated tests and 536 offline conversation evaluations. Some overlap. In a separate frozen group of twenty multilingual conversations, all twenty met strict acceptance. Seventeen used Gemini and three were deterministic. That small synthetic sample cannot predict real customer accuracy. The hosted application runs on temporary Railway credits with zero rupees paid so far. The public evaluator is closed until notification safety and access controls are approved.
>
> The four-week decision needs carrier outcomes. Can we move returns from thirty-one percent to below twenty-four, get reattempt success above seventy percent and resolve the median case in under two hours? We also need to measure outreach within thirty minutes and cost per actual rescue. Those are targets. The next step is a bounded sandbox review before any real outreach.

**Rehearsal evidence.** Six in-memory mock conversations with a fixed Monday clock verified the four confirmed flows, STOP silence and escalation. The operator workflow was previously verified separately in the hosted UI. The dated example is conditional on the recording day. A finished video still requires capture, review, upload and a playback check from a signed-out browser.

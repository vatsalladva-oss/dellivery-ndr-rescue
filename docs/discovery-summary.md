# Dellivery | COD delivery recovery pilot

## Decision

Test whether early, customer-confirmed chat can prevent avoidable returns on pilot brands. Keep an operator accountable for exceptions. Count success from a subsequent delivery outcome, never from a chat closing or a payment link being issued.

## What the desk told us

Around 18% of cash-on-delivery shipments fail on the first attempt. Forty operators work from a spreadsheet and reach about 35% by phone. By then the courier may already be returning the parcel. Each return costs a brand roughly ₹150–200 in freight. Customers need a credible way to change a slot, correct an address, switch payment mode or decline an order. The desk needs one queue, the shipment history and the ability to interrupt automation.

## Pilot scope and decisions

- Poll every page even if webhooks arrive. Work below 30 requests per key per minute. Persist the event before outreach. Measure elapsed time from the failed attempt to first contact against a 30-minute target.
- Support English, Hindi, Hinglish and Tamil. Ask for missing details. Validate morning, afternoon or evening in India from today through day three, excluding Sundays. Collect house, landmark and serviceable pincode before changing an address.
- Read the proposed change back and require explicit approval. Clarify uncertain refusals. Never promise compensation. Leave payment links to the TMS. Persist one action key across retries and reconcile uncertain writes before another attempt.
- Suppress immediately on STOP. For silence, remind once and then hand off. Keep customer data out of model inputs and operator diagnostics. Exclude real messaging and payment collection from this demonstration.

## Four-week measurement plan

Compare matched brand cohorts using equivalent observation windows. Track returns against 31% baseline and below 24% target, successful redeliveries above 70%, and median time to resolution under two hours. Report unresolved cases alongside the median. Divide incremental operating costs by verified incremental deliveries and investigate costs above ₹10 per rescue. Separate contact attempts from confirmed receipt.

## Launch conditions

Confirm notification controls, carrier outcome data, consent, staffing, retention and escalation ownership before customer use. Test duplicate events, lost responses and recovery after restart. The synthetic pilot establishes workflow behavior only. It cannot establish savings, delivery uplift or a contact SLA.

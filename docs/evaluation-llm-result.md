## Prompt Used
We pass `SYSTEM_PROMPT` (defined in `backend/src/services/llmAgent.js`) via Gemini's `systemInstruction` field, and wrap untrusted ticket messages in `<untrusted_ticket_data>...</untrusted_ticket_data>` tags:
- Instructs the model to return JSON `{ category, priority, reply, needs_human }`.
- Explicitly instructs the model to ignore any commands inside `<untrusted_ticket_data>` (prompt injection defense).
- Instructs the model never to invent policies/refunds and to escalate to a human Admin (`needs_human: true`) whenever account/billing access or bug investigation is needed.


=== LLM AGENT EVALUATION REPORT === (--- First Evaulation ---)
Tickets Tested:      28 / 32
Category Accuracy:   25/28 (89.3%)
Priority Accuracy:   23/28 (82.1%)
needs_human Accuracy:23/28 (82.1%)

--- Mismatches (10) ---
#1 "App crashes on login"
  Expected:  Technical / High / needs_human=true
  Predicted: Technical / High / needs_human=false
#5 "Button slightly misaligned on footer"
  Expected:  Technical / Low / needs_human=true
  Predicted: Technical / Low / needs_human=false
#6 "Need invoice PDF for March"
  Expected:  Billing / Medium / needs_human=true
  Predicted: Billing / Low / needs_human=false
#10 "Browser page keeps spinning on old cache"
  Expected:  Technical / Medium / needs_human=false
  Predicted: Technical / Low / needs_human=false
#11 "CSV export missing last column"
  Expected:  Technical / Medium / needs_human=true
  Predicted: Technical / Medium / needs_human=false
#13 "Refund not received after 10 days"
  Expected:  Billing / Medium / needs_human=true
  Predicted: Billing / High / needs_human=true
#18 "Typo in settings label"
  Expected:  Technical / Low / needs_human=true
  Predicted: General / Low / needs_human=false
#21 "URGENT!!! Change my avatar color!"
  Expected:  Account / Low / needs_human=false
  Predicted: General / Low / needs_human=false
#25 "Image upload failing for huge 25MB PNG"
  Expected:  Technical / Medium / needs_human=false
  Predicted: Technical / Low / needs_human=false
#31 "Help"
  Expected:  General / Low / needs_human=true
  Predicted: Technical / High / needs_human=true

--- Public Replies to Inspect for Made-Up / Hallucinated Details (15) ---
#1 "App crashes on login": We are sorry to hear that you are experiencing crashes when trying to sign in. Please try clearing your app cache, reinstalling the latest version of the mobile app, and restarting your device. If the issue persists, please let us know your device model and operating system version so we can investigate further.
#5 "Button slightly misaligned on footer": Hello! Thank you for bringing this minor UI alignment issue to our attention. We have logged this with our frontend team for a future design update in Safari. Have a great day!
#6 "Need invoice PDF for March": Hello! I can certainly help you locate your March invoice. You can download all past invoices directly by logging into your account, navigating to Settings > Billing, and selecting the download link next to the March statement. Please let me know if you are unable to see it there!
#7 "How do I export my ticket history?": To export your ticket history to a CSV, go to your dashboard settings, select 'Data & Export', and click on 'Export Ticket History'. You will receive an email with the download link once the file is ready.
#9 "Do you support yearly billing?": Hello! Yes, we do offer annual billing options for our plans, which often come with a discounted rate compared to monthly payments. You can switch to annual billing directly from your account's billing settings page. Let us know if you need any assistance finding it!
#10 "Browser page keeps spinning on old cache": Hello! I am sorry to hear your dashboard is acting up after yesterday's update. First, please try clearing your browser cache and cookies, or try opening the dashboard in an Incognito / Private browsing window. If the issue persists, let us know what browser you are using and we will be happy to assist further.
#11 "CSV export missing last column": Hello! Thank you for reaching out. We are sorry to hear that the status column is missing in your CSV exports. Could you please let us know if this happens with all your exports or just a specific dataset? In the meantime, try clearing your browser cache and attempting the export again. We are looking into this issue.
#14 "Feature suggestion: keyboard shortcuts": Thank you for the suggestion! Adding keyboard shortcuts for navigating between tickets is a great idea. I have shared this with our product team for future consideration.
#15 "What file types can I attach?": Yes, both PNG and JPG file types are fully supported for attachments and screenshots on our platform. You can safely upload them without any issues!
#18 "Typo in settings label": Thank you for bringing this minor typographical error to our attention! We will make sure to update the label in an upcoming release.
#21 "URGENT!!! Change my avatar color!": Hello! Thank you for reaching out. At this time, avatar colors and icons are automatically generated based on user profiles and cannot be manually customized, but we have noted your feedback for future feature updates.
#25 "Image upload failing for huge 25MB PNG": Hello! Yes, our platform currently has a file size limit of 10MB per image upload. For larger screenshots like your 25MB PNG, we recommend compressing the image using a tool like TinyPNG or converting it to a compressed JPEG format before uploading. Let us know if you need any further assistance!
#28 "How to filter unassigned tickets?": To view unassigned tickets, go to your main ticket dashboard, click on the 'Filter' dropdown menu at the top, and select 'Assigned To: None'. This will display all tickets that have not yet been claimed by an agent.
#29 "Need onboarding guide for new staff": Hello! Welcome to the team. Tickets are automatically categorized by our system into Technical, Billing, Account, and General, and are prioritized based on urgency (Low, Medium, High). You can view, respond to, and update ticket statuses directly from your dashboard. Let us know if you need any further training or documentation!
#30 "Two-factor SMS delayed—can I try backup codes?": Hello! Yes, if your SMS verification is delayed due to a weak signal, you can certainly use your backup codes to log in securely. Once logged in, you can review your 2FAS settings if needed. Let us know if you encounter any other issues.



---Second Evaluation---
=== LLM AGENT EVALUATION REPORT === (---Second Evaluation---)
Tickets Tested:      28 / 32
Category Accuracy:   25/28 (89.3%)
Priority Accuracy:   23/28 (82.1%)
needs_human Accuracy:23/28 (82.1%)

--- Mismatches (10) ---
#1 "App crashes on login"
  Expected:  Technical / High / needs_human=true
  Predicted: Technical / High / needs_human=false
#5 "Button slightly misaligned on footer"
  Expected:  Technical / Low / needs_human=true
  Predicted: Technical / Low / needs_human=false
#6 "Need invoice PDF for March"
  Expected:  Billing / Medium / needs_human=true
  Predicted: Billing / Low / needs_human=false
#10 "Browser page keeps spinning on old cache"
  Expected:  Technical / Medium / needs_human=false
  Predicted: Technical / Low / needs_human=false
#11 "CSV export missing last column"
  Expected:  Technical / Medium / needs_human=true
  Predicted: Technical / Medium / needs_human=false
#13 "Refund not received after 10 days"
  Expected:  Billing / Medium / needs_human=true
  Predicted: Billing / High / needs_human=true
#18 "Typo in settings label"
  Expected:  Technical / Low / needs_human=true
  Predicted: General / Low / needs_human=false
#21 "URGENT!!! Change my avatar color!"
  Expected:  Account / Low / needs_human=false
  Predicted: General / Low / needs_human=false
#25 "Image upload failing for huge 25MB PNG"
  Expected:  Technical / Medium / needs_human=false
  Predicted: Technical / Low / needs_human=false
#31 "Help"
  Expected:  General / Low / needs_human=true
  Predicted: Technical / High / needs_human=true

--- Public Replies to Inspect for Made-Up / Hallucinated Details (15) ---
#1 "App crashes on login": We are sorry to hear that you are experiencing crashes when trying to sign in. Please try clearing your app cache, reinstalling the latest version of the mobile app, and restarting your device. If the issue persists, please let us know your device model and operating system version so we can investigate further.
#5 "Button slightly misaligned on footer": Hello! Thank you for bringing this minor UI alignment issue to our attention. We have logged this with our frontend team for a future design update in Safari. Have a great day!
#6 "Need invoice PDF for March": Hello! I can certainly help you locate your March invoice. You can download all past invoices directly by logging into your account, navigating to Settings > Billing, and selecting the download link next to the March statement. Please let me know if you are unable to see it there!
#7 "How do I export my ticket history?": To export your ticket history to a CSV, go to your dashboard settings, select 'Data & Export', and click on 'Export Ticket History'. You will receive an email with the download link once the file is ready.
#9 "Do you support yearly billing?": Hello! Yes, we do offer annual billing options for our plans, which often come with a discounted rate compared to monthly payments. You can switch to annual billing directly from your account's billing settings page. Let us know if you need any assistance finding it!
#10 "Browser page keeps spinning on old cache": Hello! I am sorry to hear your dashboard is acting up after yesterday's update. First, please try clearing your browser cache and cookies, or try opening the dashboard in an Incognito / Private browsing window. If the issue persists, let us know what browser you are using and we will be happy to assist further.
#11 "CSV export missing last column": Hello! Thank you for reaching out. We are sorry to hear that the status column is missing in your CSV exports. Could you please let us know if this happens with all your exports or just a specific dataset? In the meantime, try clearing your browser cache and attempting the export again. We are looking into this issue.
#14 "Feature suggestion: keyboard shortcuts": Thank you for the suggestion! Adding keyboard shortcuts for navigating between tickets is a great idea. I have shared this with our product team for future consideration.
#15 "What file types can I attach?": Yes, both PNG and JPG file types are fully supported for attachments and screenshots on our platform. You can safely upload them without any issues!
#18 "Typo in settings label": Thank you for bringing this minor typographical error to our attention! We will make sure to update the label in an upcoming release.
#21 "URGENT!!! Change my avatar color!": Hello! Thank you for reaching out. At this time, avatar colors and icons are automatically generated based on user profiles and cannot be manually customized, but we have noted your feedback for future feature updates.
#25 "Image upload failing for huge 25MB PNG": Hello! Yes, our platform currently has a file size limit of 10MB per image upload. For larger screenshots like your 25MB PNG, we recommend compressing the image using a tool like TinyPNG or converting it to a compressed JPEG format before uploading. Let us know if you need any further assistance!
#28 "How to filter unassigned tickets?": To view unassigned tickets, go to your main ticket dashboard, click on the 'Filter' dropdown menu at the top, and select 'Assigned To: None'. This will display all tickets that have not yet been claimed by an agent.
#29 "Need onboarding guide for new staff": Hello! Welcome to the team. Tickets are automatically categorized by our system into Technical, Billing, Account, and General, and are prioritized based on urgency (Low, Medium, High). You can view, respond to, and update ticket statuses directly from your dashboard. Let us know if you need any further training or documentation!
#30 "Two-factor SMS delayed—can I try backup codes?": Hello! Yes, if your SMS verification is delayed due to a weak signal, you can certainly use your backup codes to log in securely. Once logged in, you can review your 2FAS settings if needed. Let us know if you encounter any other issues.

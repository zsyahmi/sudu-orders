# Production order design

- [Bonsai purchase orders on Mobbin](https://mobbin.com/screens/072af68a-df03-4e8c-bbf3-e9b07df8442c?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) places a clear create action above a compact table. Use a prominent New order button, quiet row separators and a single line of tools on desktop. Keep the product name stronger than its ID.
- [ClickUp project list on Mobbin](https://mobbin.com/screens/59aa54a4-1686-41c7-8526-6898cd379671?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) separates related rows under compact group labels. Use urgency groups only when both have entries. Remove them for other sorts to preserve the selected order.
- [Katana Make schedule](https://support.katanamrp.com/en/articles/5908373-understanding-the-basics-of-each-katana-screen) places production status beside priority. Here the manager changes status in the row and opens the product for a score explanation.
- The dashboard uses semantic theme tokens, restrained control surfaces, keyboard focus restoration, local dates and touch sizing. The order dashboard uses original part symbols, a local Inter font and Lucide icons.

Desktop keeps all fields visible. Tablet portrait moves the ID under the product name. Phones stack order rows and show dialogs as bottom sheets. Scores, deadline text and status labels carry meaning independently of color. The initial prototypes used browser-local workspaces. The integrated dashboard loads each workspace from the server.

## F1 assessment copy

The first iteration established a shared sizing scale, light and dark surface roles, keyboard focus, touch targets and validation feedback. Use the existing queue, dialog, account and toolbar positions during comparison. The subtle header wash, blue primary action and navy night surfaces are proposals. No change to the accepted order workflows is implied.

- Shared values live in src/styles/tokens.css. Shared interaction and dialog styles live in src/styles/base.css. Order-specific rules remain in src/styles/orders.css.
- src/components/controls contains ActionButton, FormField, ChoiceField and SearchField. Use native controls for keyboard and mobile input. The date preview uses the same readable format as the order list when unfocused. The focused editor and its calendar follow the browser locale.
- Use explicit field labels, associated feedback and visible focus. The workspace button uses its own text and a visually hidden action label. The reset confirmation focuses Cancel.
- Check 1280 × 850, 1024 × 768, 768 × 1024 and 375 × 812 in both themes with the same synthetic data. No change to list grouping, inspector placement, draft retention or post-creation sorting is in scope.

## F2 assessment proposal

F2 supersedes the F1 layout constraints only in this isolated copy. The summary counts became shortcuts into the queue. Past due, Due today and In progress are overlapping views of open orders. Each count covers the workspace and choosing a view clears the search, status and sort. Bonsai informed adjacent search and filtering and quieter row dividers. ClickUp informed the named urgency switch. Grouping applies to descending priority in Active and In progress, with headings only when both buckets have entries. Katana informed retaining editable status beside the ranking. Order ID descending is the existing newest-first order.

F2 removes decorative part symbols and uses 53 px minimum desktop rows. Tablet portrait combines product and ID. Mobile uses a continuous queue with status beside the product and the priority explanation next to the date. Dialogs, scoring, storage and sample data stay at F1.

## F3 assessment proposal

F3 keeps the F2 queue and ranking. The comparison covered side-by-side inspection, centered forms, tinted headers and dismissible phone sheets. The Bonsai queue and Katana schedule above informed retaining the table and status changes during inspection.

- From 1120 px the nonmodal inspector sits beside the selected order. At smaller widths details use a centered dialog, switching to a bottom sheet at 620 px and below. Drag the header down more than 80 px to dismiss, use Close or press Escape. Navigation follows filtered and sorted results. An order leaving those results closes the inspector.
- New order shows the current workspace, initial Pending status and a priority preview for valid input. It calls the existing score function. Saving follows F2 behavior. A dismissed draft is discarded.
- The workspace chooser sits below the account control from 960 px. Reset is a separate confirmation with Cancel initially focused. No authentication or persistence changes.

## F4 assessment proposal

F4 supersedes the F3 draft dismissal and post-creation sorting rules in this prototype. [Todoist on Mobbin](https://mobbin.com/screens/75c4093b-73e7-4344-b2e7-54e90d94e58c?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) places Undo next to a short change summary and a dismiss control. [ClickUp on Mobbin](https://mobbin.com/screens/cbcd3104-a720-4b99-8515-604294b6b40c?utm_source=chatgpt&utm_medium=ai-assistant&utm_source_platform=mcp) keeps the list visible while offering recovery. Use F3 controls and theme tokens to put feedback above the queue or inside the selected inspector.

- One status change can be reversed until dismissal, replacement by another change, account switch, reset or page reload. Reversing uses the ordinary checked status write. A stale snapshot refresh invalidates the action. Undo never deletes an order.
- Each demo workspace has one unfinished order per browser tab. Session storage retains partial fields through reload. On storage failure, show a warning and keep edits in memory. Closing, dragging down or pressing Escape preserves input. A successful save, confirmed discard or successful reset clears that workspace’s draft in this tab.
- Creating an order preserves search, view, filters and sorting. View order can inspect an item outside the results without changing those controls. A no-match state offers to remove just the status filter or search. Show all orders still resets the view.

## F5 assessment proposal

The request to restore item pictures supersedes F2’s decision to remove them. The original F1 PartIcon component supplies the three product-family illustrations. Shaft and sleeve products, housings and similar parts, and the fallback ring share drawings. The pictures are illustrative. Product names and IDs identify individual orders.

Keep the illustration inside the existing product button, hidden from assistive technology. The size ranges from 28 to 38 px and returns to 28 px for the compact table. This keeps the F4 queue density and preserves the single keyboard target. The F4 score, status, draft and inspector behavior remain unchanged. See the [visual checks](../../e2e/visual.spec.ts) for the frozen F17.1 regression baseline.

## F6 recovery and selection assessment

Extend the F4 Todoist and ClickUp feedback references with the F5 row illustrations and existing dialog layout unchanged. Keep one recovery action. Name the affected order when it differs from the open inspector. The action stays in the queue on desktop and travels inside a modal on smaller screens. Use the existing danger treatment for failed writes. A retry repeats the requested status through the same snapshot check. Refreshing a stale snapshot invalidates its action.

Selecting the current view or workspace preserves the queue. Switching workspaces still clears it. Escape belongs to the open picker or search field before a docked inspector.

## F7 queue and text enlargement assessment

The Bonsai purchase order toolbar and ClickUp grouped list linked above informed the compact search controls and conditional group headings. Keep the F6 default queue. With a narrower effective text width, move from a table to the existing stacked mobile rows. When less than 19 rem is available, stack the toolbar controls and move the counts below the navigation labels.

Group is available only when both urgency sections have matches and the default priority sort is active in Active or In progress. Preserve its saved preference when hidden. Show the matching count against the current view total when narrowed. Completed uses Due date ascending by default and excludes Priority.

Name every product button with the product and order ID. The empty state lets managers edit the selected query. Clearing a status filter returns focus to the filter. Showing all orders focuses the results.

## F8 assessment of toolbar stability and enlarged text

This copy supersedes the F7 rule that hides Group during a search in Active or In progress. Keep its position using the existing disabled state when grouping would have no effect or would break the sort. The ClickUp grouping and Bonsai order toolbar references above inform that placement. Preserve the preference until grouping applies again.

When narrowed, show one result count above the list and keep the workspace identifier below. At a page width of 19 rem or less, reuse the F7 styled select pattern for the six views and counts. This preserves text size and prioritizes the first order while adding one tap to switch views. Wider layouts keep direct navigation.

## F9 recovery assessment

Keep control behavior, keyboard support and recovery consistent across the queue. SuDu keeps its production queue, named work orders and compact status editing. Use the existing F4 Todoist and ClickUp feedback references and the F8 audit evidence. A change belongs to the order that was edited, even when the manager has advanced to a different one.

- Show the restored ID, product and status inside an open inspector. Dismiss returns focus to Order status. Moving to another order clears the message. With no inspector, use the existing transient queue notice.
- Keep creation failures with the affected workspace draft until the next edit, successful submission or discard. The draft fields persist in session storage. The failure message is in memory for this page session. Reset write errors stay in the confirmation.
- Name a local draft before discarding it. Check the current storage snapshot before reset. If it differs, refresh orders and replace the destructive action with review. Focus the first added or modified row when possible. A new confirmation is required for reset. A failed read leaves reset unavailable until the snapshot can be checked.
- Browser storage comparison cannot make simultaneous writes atomic. A deliberate reset still recreates sample data and can recycle demo IDs. Production needs a transactional revision check and durable IDs.

## F10 inspection and mobile queue assessment

This proposal supersedes the F3 tablet modal rule where a table and an inspector fit together. The landscape comparison tested whether managers could inspect a job and still see nearby orders. The design keeps SuDu's editable production rows and sticky status inspector. The Bonsai and ClickUp Mobbin screens linked above inform adjacent search, filtering, grouping and the compact status column.

- At 1024 × 768, compare Valve housing with Motor casing using direct row selection. Keep the order identifier under the product, plus quantity, due date, priority and the status picker. The inspector docks when at least 62 rem are available and the viewport is either at least 1120 px wide or at least 992 px in landscape. Below that, keep the modal or phone sheet. Re-evaluate on resize and text enlargement. Keep the selected order when rotating.
- At phone widths up to 700 px with more than 19 rem and at most 43.75 rem available, place Filters beside search and disclose the existing status, sort, direction and grouping controls together. Preserve all six views and product pictures. Show active constraints when collapsed. When Remove status filter needs to focus a hidden control, expand it first. At 19 rem or less keep the enlarged F8 view picker and stacked tools.
- Compare the same sample orders, local day and appearance. Direct selection reduces the taps for a visible target. Reaching secondary tools takes an additional tap. These are observed interaction counts, not a timed study.

## F11 priority explanation and mobile status removal

Assessment only. Keep the F10 queue and the scoring policy in src/orders.ts. The saved Bonsai purchase order screen above informed keeping the list compact and aligning labels with values. The ClickUp list above informed keeping applied filters visible next to the results. Use the existing F10 inspector, Inter text styles, touch targets, neutral surfaces and overdue color in both themes.

- Break out the actual contribution from urgency and quantity. For overdue orders show the base and capped increment. Completed orders have no priority.
- In descending priority only, explain a later deadline winning over the next visible open order with an earlier date. Compare the two calculated contributions, even in filtered results. Hide the comparison outside the queue or on ties. This is an explanation of the existing ranking, not a scheduling recommendation.
- With phone tools collapsed, the applied status button clears only status and returns focus to Filters. Search, sort and direction survive. The expanded controls retain their existing behavior.
- Check Motor casing against Steel bracket, switch to Pending for Flange coupling, then check completion. On mobile search for shaft with Pending and Quantity selected and clear Pending. Both matching orders should return.

## F12 deadline policy experiment

In this copy only, the F11 hybrid score for due-today work is superseded by the rule in src/orders.ts and the README. Higher scores still sort first by default. Future work tops out at 84, today's work spans 85–90 and overdue work spans 91–100. This preserves the rank of future orders relative to each other. Larger orders due today can still win on the existing quantity tie-break. The proposal assumes a local calendar date is a hard deadline and has no capacity information. No stored orders are migrated.

The saved ClickUp list on Mobbin linked above informed the three compact row groups and omission of empty groups. The Bonsai purchase order table informed retaining the order actions in place. Use the existing calendar icon and warning text for Due today, with a matching surface role in each theme. The 26 px minimum group heading is a label. Use 52 px table rows and keep the existing 44 px interactive minimum. Show groups only in the supported descending priority views with multiple populated groups. Other sorts and continuous mode preserve the selected order sequence.

Check Steel bracket immediately after the three late jobs and ahead of Motor casing, then complete and undo it. Confirm that the filtered view and inspector both show 85. Preview a 1,200-unit job due today at 90. A 5,000-unit job due tomorrow scores 84 and even one day late scores 91.

## F13 workspace calendar assessment

This copy supersedes browser-local deadline evaluation. The F12 account selector and form are the visual baseline. The saved Bonsai purchase order screen above informs keeping date context by the workspace and away from the list tools. The ClickUp grouping pattern remains in place. Use the existing secondary text color and size below the workspace name. At 19 rem or narrower, retain the mark and its accessible name while hiding the adjacent wordmark. Give a visible, non-blocking explanation for earlier deadlines. Keep the F12 score ranges.

At 23:30 on 30 Dec 2026 in Malaysia, a device in Seoul reads 00:30 on 31 Dec. With the same saved orders, Steel bracket should still be due today and Flange coupling due tomorrow. At Malaysia midnight the filtered list advances and an open inspector stays on its order. Refresh the workspace date every 30 seconds when visible, on return and on reconnect. Leave due dates, draft contents and order identifiers untouched. The public demo timezone stays fixed through reset. No authentication, server polling or timezone settings are included in this assessment.

## F14 interrupted order creation

The existing Bonsai purchase order reference above informed the stable primary action. ClickUp's compact list groups and the F13 workspace chooser informed the draft picker. Keep the product illustration, a stronger product name and a secondary quantity and deadline. Use the same modal and phone sheet as the existing form. On narrow screens a second action row costs a visible order while drafts exist.

The backend decisions allow product and quantity reuse, a fresh deadline and a separate pending order. After two typed characters, offer workspace matches only while quantity is empty. Never submit a suggestion or a repeat automatically. Single drafts resume directly. Multiple drafts require a selection and reset names all affected drafts in the tab.

Unconfirmed submissions preserve their original payload. Corrections use a separate editable copy and share the request key. The local scenario control selects a winner for testing. Backend integration still needs generated types, an authoritative generation and order result, read-only reconciliation, bounded retries, authentication and session recovery. Ordinary retries keep all original values. Stop retrying those values on correction. A confirmed result is read-only and does not authorize editing a saved order.

### F15 · review and recovery

Keep the Bonsai purchase-order hierarchy and ClickUp list actions linked above. The F14 inspector owns Undo for its order. The queue keeps the latest action in its existing feedback strip. The existing status pill retains the saved label during a delayed check. The conflict strip names the product, order number and latest status, then offers the intended change. At narrow widths the inspector stays modal. All examples use synthetic orders.

### F16 · quantities from history

The Bonsai purchase order list linked above keeps order numbers visible. ClickUp separates primary item names from compact supporting details. In the existing F15 suggestion row, put the permanent ID below the name and align quantity at the end. Reuse the queue illustration and the draft picker typography. Keep the reference in the saved draft strip after selection and in the picker when two drafts share a product. The manager can change the entered quantity without changing the historical reference. The selectable row remains a native button and sends keyboard focus to Quantity.

### F17 · Working through a backlog

[Squarespace Orders](https://mobbin.com/screens/b4b70475-af8a-4eaa-a1e5-1dab7bfdd50c) keeps filters above the table, presents a result range and uses paired arrow controls. [Dub Customers](https://mobbin.com/screens/07577cce-bbcc-42e0-bc48-29b837804b02) puts counts and navigation at opposite ends of a compact footer. The candidate repeats navigation above and below long pages, with a styled page selector for direct access. Reuse the inspector arrows and the existing type, spacing, focus and touch tokens. A single page retains the original table. The group badges show totals over all matches.

### Integrated sign-in

[WorkOS sign-in on Mobbin](https://mobbin.com/screens/b3d15bc2-8eb5-4130-89f5-d78782355aee) informed the centered brand mark, restrained heading, pale background, compact panel, stacked labels and full-width submit action. The approved SuDu F17.1 workspace chooser supplies the two scenario buttons, factory icons, manager captions, selected check, Inter typography and focus tokens. Both buttons start unselected. Selection fills demo credentials for a deliberate sign-in. The queue mounts only after session and order verification.

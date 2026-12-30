# Ticket Status Transition Table

Allowed statuses: `Open`, `In Progress`, `Waiting on Requester`, `Resolved`, `Closed`.

| From Status | Allowed Next Statuses | Who Can Perform It | Notes |
| :--- | :--- | :--- | :--- |

| **Open** | `In Progress`, `Resolved` | Admin (`In Progress`, `Resolved`), Requester (`Resolved` self-resolve) | Unassigned ticket waiting for Admin takeover. Cannot jump to `Closed` or `Waiting on Requester`. |

| **In Progress** | `Waiting on Requester`, `Open`, `Resolved` | LLM (`Waiting on Requester`, or `Open` on handoff/failure), Admin (`Waiting on Requester`, `Resolved`), Requester (`Resolved`) | New tickets start `In Progress` with LLM Agent; if LLM needs human or fails, it unassigns and moves to `Open`. |


| **Waiting on Requester** | `In Progress`, `Resolved` | Requester reply / Admin takeover (`In Progress`), Admin or Requester (`Resolved`) | Requester reply moves ticket back to `In Progress`. |


| **Resolved** | `Closed`, `In Progress` | Admin (`Closed`, `In Progress`), Requester (`In Progress` reopen) | Only Admin can close a resolved ticket. |


| **Closed** | *(None)* | *(None)* | Terminal state. All transitions from `Closed` are rejected (`400`). |





### Additional Rules
- **LLM Agent (`role = 'agent'`)**: Can never mark a ticket `Resolved` or `Closed`, and cannot log in.
- **Requester (`role = 'requester'`)**: Can only manually mark their own ticket `Resolved` (or reopen `Resolved → In Progress`).
# Access

Spaces have owners, editors and viewers; decks can be public, password-protected or private; and you can share a deck or folder with one person.

- A new space keeps every deck private, regardless of the status or password you request, until the server operator runs `mise run space:publishes <name> on`. That command also resets every existing deck to private and clears its password so nothing goes public by surprise.
- Everyone can find public decks in the catalog.
- Even on a public deck, only space editors, space owners and people you've shared the deck with can read comments.
- If a signed-in account can't open a deck, the server returns `404`, as if the deck didn't exist. A visitor who isn't signed in gets `401`.
- To edit a shared draft from the deck origin, a page needs a ticket. The studio gives one to anyone who can edit the deck (`POST /api/presentations/<slug>/edit-ticket`), for that deck only, and it opens one connection within a minute. That connection ends when the session that asked for the ticket ends, or after two hours, whichever comes first. Losing edit access ends it within 30 seconds.
- To share, type the account's exact handle. Only owners can see the account list.
- Someone you give edit access to a deck can't change its status, password or folder, or move it to the trash.
- The CLI uses a personal token. Even an owner's token has at most editor privileges and can never change a deck's status, password or sharing list.
- Where accounts can create spaces (`NUXT_SPACE_SIGNUP=1`), an owner can delete a space, and you can delete your account, from the page `/account`. For 30 days, either can be restored as it was. The first space can't be deleted. The code calls this closing and reopening.
- After those 30 days, the server erases the space or the account for good, if its operator has turned this on (`NUXT_SPACE_PURGE`). The address of an erased space is never given to another one.
- Nothing suspended is erased: neither a suspended space, nor the account of its owner, nor a suspended account. A deleted team also waits while the only owner who could restore it is suspended. A deleted account waits while it is the only one that can restore a deleted team that still has days left.
- An invited person who never signed in, and who is a member of no space, is erased too, 30 days after the invitation at the earliest.
- When you delete your account, your personal space goes too, but decks you wrote in a team's space stay there. Once your account is erased, their history shows a deleted account in place of your name.
- A space that is open always keeps an owner: the server refuses a change that would remove the last one, with a `409`. Only suspending an account can leave it without one.

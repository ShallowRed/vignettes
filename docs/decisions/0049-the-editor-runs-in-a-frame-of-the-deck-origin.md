---
status: proposed
date: 2026-12-30
decision-makers: Lucas Poulain
---

# 0049 The editor runs in a frame of the deck origin

## Context and problem

Where does the browser draw the deck that a person edits, when someone else may have written it? The preview, the outline and the page layouts each draw the content of the deck, and the origin of the studio holds the session of the person, which opens every space they belong to ([0042](0042-the-decks-of-a-space-on-a-subdomain-of-the-deck-origin.md)).

## Considered options

- The preview alone in a frame. Set aside because the outline draws a miniature of each slide, the panel of the layouts measures a hidden drawing, and a click on a slide leads to its text: it would take a frame for each miniature, and an exchange of measures at each key.
- The editor on the origin of the studio, with more refusals in the renderer. Set aside because the first script that passes the renderer would act with the session of the person.
- A frame of the studio in a sandbox without `allow-same-origin`. Set aside because [a frame inherits the sandbox of its parent](https://html.spec.whatwg.org/multipage/browsers.html#sandboxing): a video or an application that a slide embeds would lose its cookies and its storage.
- The shared draft connected from the edit page, which would pass each change to the frame. Set aside because a busy edit page delayed the changes: a reload then lost some of the last keys, in Chromium and in WebKit.

## Decision

The edit page of the studio shows the whole editor in a frame of the deck origin of the space, `/editor-frame`. The frame has no session. The edit page keeps what needs one: the bar with “Preview”, “Present” and “Publish”, the solo save, the publication, the uploads and the images of the space. The two speak through one `MessagePort`, whose messages `layers/studio/shared/editor-frame/messages.ts` describes, and each side checks what it receives.

The frame opens the shared draft itself, with an edit ticket that the edit page asks the studio for. A ticket opens one deck for one account, once, within a minute.

An instance of one origin shows the same frame from its only origin, without the separation.

## Consequences

- A script that runs in the drawing of a deck reaches neither the session, nor the other decks, nor the studio. It still reads and changes the deck that is open, sends images to the space, and can read an image of the space whose address it knows.
- Such a script can hand an unused ticket to another site, which then writes in this one deck until the connection closes: at the next check of the account, within 30 seconds, when the session or the right to edit ends, and after two hours at the latest.
- Opening the editor loads a second page.
- A link of a slide opens in a tab from the preview: followed in the frame, it would put another page in the place of the editor.
- An instance of two origins needs its proxy to pass WebSocket connections on the deck origin too.
- A new exchange between the editor and the studio gets a message in `messages.ts`, and a change of an existing one raises `EDITOR_FRAME_VERSION`: a tab opened before a deployment asks for a reload.
- The bar and the editor share one place on the screen, across two documents. The frame tells the page when a panel or a menu takes the place of the bar, and the page hides the bar.
- “Publish” waits for half a second after the bar appears or moves, so that a script of the frame cannot bring it under a click already on its way.

## Confirmation

- `test/unit/studio-without-decks.test.ts` checks that no page of the studio draws a deck or a component of the editor outside the frame, in error in the CI.
- `test/unit/editor-frame-messages.test.ts` checks that each side refuses a message it does not know, and `test/unit/editor-frame.test.ts` that the edit page gives its port to its own frame alone, in error in the CI.
- `test/unit/security-headers.test.ts` checks which page may show the frame, and which frames the studio may show, in error in the CI.
- `test/e2e/editor-frame.e2e.ts` runs a script in the frame, and checks that it reaches neither the studio nor the session, in Chromium, in error in the CI.
- No automatic check runs the editor in Firefox and Safari: we try it by hand after a change of the frame or of the bar.

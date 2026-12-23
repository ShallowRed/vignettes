# Interface

Angle: what a person sees and does in the studio, the site and the decks after the branch. The behaviour of the data, the place of the code and the tests belong to the three other grids.

Read: [docs/design](../design/README.md), the neighbouring components of `layers/studio/src/components` and the stylesheets they use, `layers/studio/i18n/locales`, the recette files of the branch. The reviewer starts the studio of the branch and captures each changed screen at the width of a computer and of a phone.

Rules of the studio:

- In a header, the main action is a filled button, the frequent actions are quiet buttons with their label from the width that leaves the title its place (`xl` in the editor), the rare actions are in a menu, a state is a text with an icon, and the preferences and help links are in the account menu.
- A screen holds the texts of the real service: no caption that repeats the title or the fields, no instruction that a button already says, no text about how the screen was designed.
- Few borders and nested containers, few animations; no thick line along a single side of a rounded element.

Questions:

- After each gesture, what does the person see: which page, which message, where the focus goes, which address?
- At the width of a phone, what becomes of the header, the breadcrumb, the lists and the menus? Does an element disappear or overflow?
- Does each new element have its states: rest, hover, active, keyboard focus, disabled, loading, empty list, error?
- Does a new element use the components and classes of the elements with the same role (card, badge, action menu, header)? Does a correction hold for the neighbours that have the same defect?
- Does each button and link have an accessible name? Is a change of state announced? Does the order of the focus follow the visual order?
- Are the texts realistic, in French and in English?

A finding names the screen, the state and the width, what the capture shows, what it should show and the rule that founds it, with the path of the capture.

## Counter-examples

---
status: proposed
date: 2026-12-31
decision-makers: Lucas Poulain
---

# 0002 A slide composes on one scale, one line and one grid

## Context and problem

Which sizes, which spaces and which edges does a slide take, so that a text, a table, a chart and a diagram read as parts of the same page, in every layout and under every theme? An author writes markdown and chooses a layout: the theme and the components place everything else. A slide is read from the back of a room, and a deck written for a theme keeps its place when the theme changes.

## Considered options

- A size and a margin for each component, tuned by eye. Set aside because two components side by side then differ by one or two pixels, which reads as a mistake.
- A single modular ratio, as `1.2` between two steps. Set aside because neighbouring steps look alike and their line heights share no measure.
- The content of a slide aligned at the top. Set aside: the body stays centered in the height its title leaves, and the title keeps its place.

## Decision

The measures below are those of the dsfr theme, on a slide of 1,200 by 800 pixels. Another theme changes the sizes by the tokens, and keeps the relations.

### Scale

A slide takes its texts from five sizes, set far apart: 18 pixels for the small text (captions, tables, axes, labels), 24 for the body, 32 for a lead text, 40 for the title of a content slide and 64 for a cover or a section. Tschichold sets this bound, three sizes in most works and five at most (*The New Typography*, p. 70), and Müller-Brockmann asks for differences of size that show clearly (*Grid Systems*, p. 45). Between two texts of one size, the weight makes the difference: a heading inside the body is a bold line of body text.

A block of code takes 16 pixels, since the letters of a monospaced font look larger. 16 is also the size of the densest diagrams and of the small text of a narrow column, and no text goes below it, unless a drawing shrinks as a whole to fit its slide. An author who asks for larger or smaller text (`:layout{text}`, `::Columns{size}`) moves by half a step of the scale, and a highlighted message has one more size, 48 pixels (`::Highlight{size="lg"}`).

### Line

The body line is 36 pixels high, and a third of it, 12 pixels, is the module of every height: 24 for the small text, 48 for the lead text and the title, 72 for the cover. Three lines of small text take the height of two lines of body text, so a caption column and a text column meet again (*Grid Systems*, p. 87).

The spaces are counted in thirds of the line too: one inside a group of text, two between the parts of a figure, three above a heading, four around a block, a table row included.

### Grid

The horizontal margin and the gutter are the same, 48 pixels. The text area then divides into 2, 3, 4, 6 or 12 columns of whole pixels, as Gerstner builds the grid of *Capital* (*Designing Programmes*, p. 16). Columns of text, a media beside its text and the panels of a chart take whole columns.

Everything starts on the left edge of its column: titles, texts, marks of lists, first column of a table, names of the rows of a chart, drawings, images and their captions, as Tschichold sets titles and captions (*The New Typography*, p. 208 and 210). A photo in `cover` runs to the edge of the screen; an image or a page with a frame stops at the margins.

### Lines and marks

A rule or a border separates, a fill marks. A table has a strong rule under its headings, as the one Tschichold composes (*The New Typography*, p. 104); we add thin rules between its rows, which the eye follows on a screen, and no fill. Arrows are 2 pixels wide, with a head of 12 in the diagrams, the steps and the sequences; Mermaid draws its own heads. The lines of a chart are 3 pixels wide. A chart has no tick dashes, and its base line in the color of the text; its bars stand on that line and take two thirds of their step. A drawing takes half of the height of the slide at most, and 1.5 times its height in width at least (Tufte, *The Visual Display of Quantitative Information*, p. 186 to 190), unless its rows need more height or its author sets one.

The steps of a row are texts in columns, without a frame: the step of the moment is the last to appear, and the steps before it fade unless the author keeps them. The number of a step, of a card or of a zone is a figure in the accent in front of its title. In a step, the pictogram or the icon above the title starts on the left edge of the column too, without the empty margin of its file.

The label of an arrow stands clear of the cards: the diagram widens its gaps until the label fits, breaks into lines a label that would take more than half of a column, and sets the labels of the rows above the cards when one of them still has no room. A label that a line goes through stands on a plate. Four cases stay with the author, who moves a card or shortens a label: an arrow that passes a row or a column puts its label on the card it passes, two arrows that cross between two rows put their labels on the same point, a label above the cards can cover the head of an arrow that comes down next to it, and six columns inside regions go past the margin under the minimal theme.

## Consequences

- A component reads its sizes and its spaces from the tokens of the theme kit (`--text-small`, `--text-step-1` to `--text-step-4`, `--leading`, `--leading-small`, `--flow-space`, `--block-space`, `--gutter`). It counts its other spaces in thirds of a line, or in halves of a third, as a rule.
- The lists, the tables and the quotes of dsfr and minimal come from the layout preset: a theme sets colors, and overrides a size by its token.
- Existing decks change: a heading inside the body is smaller, the texts of the small diagrams and of the narrow columns are larger. A deck that filled its slides may need a line less.
- The components read tokens that a theme compiled with an earlier kit lacks, `--gutter` and `--text-small` among them. We publish the themes of an instance again as we deploy the change to it.

## Confirmation

- `test/e2e/composition.e2e.ts` checks, in error in the CI, the sizes, the line heights and the left edges of the texts of a deck of tables, lists, columns, quotes, code, charts, diagrams, steps, sequences, tours of a file and images, and the labels of the diagrams against the cards, the arrows and one another. `test/e2e/charts.e2e.ts` checks the names, the numbers and the bars of the charts.
- The reviewer checks by hand that a new component reads the tokens, on a slide beside a text and a table.

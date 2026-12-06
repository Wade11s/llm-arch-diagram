# Style reference

The visual language of the reference diagrams, as an author needs it. Every number carries its source: [measured html] from the reference pages, [measured image] from the corpus images, or [package] from the measured default tables. `bun run style:measure` rewrites the measurement table and `bun run style:check` refuses a number that is in none of those sources.

## Title

One line at the top of the canvas, in the accent colour and never in ink. Add a second line only when the model name and its size need different lines. The most common page sets the title at 100px [measured html] on a 2000px [measured html] canvas; the package title is 105px [package] at weight 700 [package]. The caption under the column is the entrance, not a second title.

## Emphasis

`em()` marks the payload of an annotation: the parameter count, the context length, the number of heads. It is the only inline emphasis the reference uses. Three pages in four carry at most 11 accent runs [measured html] and the busiest carries 23 [measured html]; inside the main column three pages in four carry at most 1 [measured html]. Emphasise the number or the term, never a whole sentence, and never a node label that is already the only text in its box.

## Nodes

The most common node label size is 29px [measured html] against 34px [package]. The most common box height is 58px [measured html] against 61px for an operator row [package], with a most common 4px border [measured html] and a most common 18px radius [measured html] against 30px [package]. The images measure the same box height, 58px [measured image], so the two sources agree. Keep a label on one line, and break with `br()` only at a phrase boundary.

## Notes

The most common note size is 31px [measured html] against 38px [package], at the most common weight 700 [measured html]. They sit outside every panel: in the lane beside the column for long text, against the anchor box for a short number. Half the pages carry between 9 [measured html] and 18 [measured html] annotations. Write one clause and one number. Choose the position from the `note` enum and let the layout place it.

## Panels

Panels nest 2 deep and no deeper [measured html]: an outer plain panel, a tinted repeat panel inside it, and detail panels beside the column, never inside one another. The most common panel border is 4px [measured html] against 5px [package]. The middle half of panel radii sits between 34px [measured html] and 49px [measured html]; the package uses 50px [package] for the outer panel, 65px [package] for the repeat panel, and 40px [package] for a detail panel.

## Badges

A badge is a small chip at the lower edge of the box it counts. The most common badge is an 8px radius [measured html] and a 48px height [measured html], sitting 48px below the owner's top edge [measured html]. The package sizes a badge 54 [package] by 52 [package] at radius 18 [package], 4px from its box [package]. A badge carries the routed or shared count, not a second label.

## Leaders

A note joins its anchor with a dashed, arrowless leader. The most common leader dashes 2px [measured html] on a 9px gap [measured html], and the longest dashes reach 17px [measured html]. A solid line means flow, a dashed one means explanation, and a detail panel uses the same language: a dashed border and a dashed connector to the node it explains.

## Accent

Accent says what to carry away, and it is scarce. It marks the title, the emphasis run inside a note, the border of an accented detail panel, and one attention label in the column. Three pages in four keep at most 11 emphasis runs [measured html], 2 accent borders [measured html], and 1 accent label inside the column [measured html]. Every page carries the accent in the title, 1 [measured html]. Every other role stays ink, panel grey, or the repeat fill.

## Rhythm

Vertical rhythm: the most common gap between the bottom of a main-column box and the top of the next is 45px [measured html], against 60px in the package [package]. The images measure a top-to-top pitch of 100px [measured image] for boxes 58px tall [measured image]. Larger gaps separate blocks from the operations inside them. The right band starts 128px right of the main panel [measured html], against 116px [package].

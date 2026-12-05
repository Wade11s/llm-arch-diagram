# Format rich text

A `RichText` is a `readonly RichRun[]`. A run is a string, `{ em: text }`, or `{ br: true }`. Use `em(text)` for accent content and `br()` for a deliberate line break, inside any label, note, or title.

## em

Builds one accent emphasis run for a RichText array.

- `text`: `string` - The text to emphasize.

Returns `{ readonly em: string }` - The RichText emphasis run.

`em('128k')`

## br

Builds a line-break run that ends the current RichText line.

Returns `{ readonly br: true }` - The RichText line-break run.

`br()`

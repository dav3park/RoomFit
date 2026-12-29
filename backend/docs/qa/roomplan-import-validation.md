# RoomPlan scan import policy

## Principle

An upload records how the furniture stands in the room today. `POST /api/rooms/upload`
never moves, rotates or drops scanned furniture; problems are only flagged. The user
decides in the editor whether to change anything.

Until this policy the server searched for a "safe" position and could drop furniture. On two
real studio scans it moved five items each (typically 3-7 cm, and in one room a stove by 68 cm).

## What is checked

`RoomPlanImportValidator` rejects only unusable data: non-finite numbers, negative wall sizes,
duplicate IDs. `RoomService` rejects unsupported types and non-positive sizes as before.

| Code | Meaning |
| --- | --- |
| `FURNITURE_OVERLAP` | The body overlaps another item. One warning per item. |
| `FURNITURE_OUT_OF_BOUNDS` | The body crosses a wall face by more than 2 cm (scan coordinates are rounded to 1 cm). |
| `ROOM_WALL_DIMENSION_NORMALIZED` | A wall endpoint differs slightly from `room.width`/`depth`; both are kept. |
| `ZERO_WALL_THICKNESS_ACCEPTED` | RoomPlan reports walls as surfaces; thickness 0 is kept. |

Built-in fixtures are never flagged. A stove on a base cabinet or sink, and a chair under a desk,
are not overlaps. `originalPosition` holds the scanned position; the `normalized*` fields are null.

Rooms uploaded earlier can still hold `FURNITURE_REPOSITIONED`, `FURNITURE_ROTATED_AND_REPOSITIONED`
and `FURNITURE_UNPLACED`. Do not delete them: they are the only record of the scanned positions.

## Working with a room that has flagged furniture

- `PUT /api/rooms/{id}/layout` and `PUT /api/layouts/{id}` accept furniture outside the room
  only while it stays exactly where it was stored. A new position must be inside.
- The web recommendation engine does not blame a proposal for problems between items it was told
  to keep in place, but new or moved furniture is still checked against all of them.

## Response

`RoomResponse` has `importStatus` (`ACCEPTED` or `ACCEPTED_WITH_WARNINGS`) and `importWarnings`.
Client UUID ownership is unchanged; header-less RoomPlan uploads stay in legacy scope.

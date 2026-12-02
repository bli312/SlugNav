# Create a hamburger menu, replace top buttons with React Native Icons

---
id: US-4.7-T-1
story: 4.7
sprint: 4
assignee: Ian Bunsirisert
estimate_hours: 2
---

## Description
My task was to replace all the top menu buttons with React Native Icons. This makes the main page less overwhelming for the user, as all the buttons are hidden away until they want to access it. It was opened as an [issue](https://github.com/bli312/SlugNav/issues/125) on GitHub and merged as [Pull Request #137](https://github.com/bli312/SlugNav/pull/137).

## Specs
- Replaced old `src/components/account_header/AccountHeader.tsx` buttons with `src/components/account_header/SandwichBar.tsx` and `src/components/account_header/SandwichIcons.tsx`
- Tapping the profile icon reveals and closes the sandwich bar, which reveals pages the user can navigate towards.
- The sandwich bar uses React Native easing in and easing out animation frames so the sandwich bar being revealed or closed does not look clunky.

## Requirements
- Replace test conditions of `tests/places/account-header.spec.tsx` to fit new buttons accessibility controls.
- Existing tests must keep passing.

## Acceptance criteria
1. Must utilize React Native Material Icons for replacement button visuals.
2. Icons used must represent the navigation page accordingly.
3. Icons and bar must be animated when opened and closed by the user.

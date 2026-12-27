# 1.0.0

Made from the last version of the prototype (P1.1, 13 September 2026), with every tool kept.

**New**
- A program with its own window, icon and file type. No account and no internet: the online database is replaced by files.
- First page: projects first, with pictures, search and trash.
- Connection to Papershelf.

**Repaired**
- An example opened from the first page was built over the last project and replaced it.
- **Send to** Pro and Poster made shapes that could not be seen, and links without ends. All directions work now.
- Links between the screens of a prototype were missing in its exports and in Mermaid.
- Pro stopped at the first save of a project of more than 2 MB. The 2 MB limit is gone.
- Save, the project name and Projects were hidden at the end of the bar on a laptop screen.
- Trash did nothing on the first page.
- The poster templates opened in a corner, and over an imported poster.
- White boxes of the Pro examples had no border on a white page.

**Known limits**
- `intersectAll` loses the holes of compound shapes. No artboard and no clipping mask in Pro. See `docs/`.
- Two people cannot work on one project at the same time.
- Online picture and icon search needs the internet; everything else does not.

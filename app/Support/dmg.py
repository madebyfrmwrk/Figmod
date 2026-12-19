# The installer image's settings, for dmgbuild (https://github.com/dmgbuild/dmgbuild), which
# scripts/release.sh runs with `-D app=<Figmod.app> -D background=<the window's background>`. Laid out as Figma's own installer is,
# measured from its .DS_Store: a window 666 by 498 over a background of 666 by 476, icons of
# 120 points with 12-point labels, the app at (182, 195) and Applications at (487, 195), by
# their middles.
import os.path

app = defines["app"]
name = os.path.basename(app)

format = "UDZO"
files = [app]
symlinks = {"Applications": "/Applications"}

# The window's icon and the image's in the sidebar: the app's own.
icon = os.path.join(app, "Contents", "Resources", "AppIcon.icns")
background = defines["background"]

window_rect = ((200, 140), (666, 498))
default_view = "icon-view"
show_status_bar = False
show_tab_view = False
show_toolbar = False
show_pathbar = False
show_sidebar = False
arrange_by = None
icon_size = 120
text_size = 12
label_pos = "bottom"
icon_locations = {name: (182, 195), "Applications": (487, 195)}

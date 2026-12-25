HygieneIQ camera link
=====================

This program connects the CCTV cameras in your restaurant to your HygieneIQ account.
It needs a PC that is on the same network (Wi-Fi or cable) as the cameras or the recorder,
and that stays on while the restaurant is open.

WINDOWS 10 or 11
  1. Unzip this folder somewhere permanent, for example Documents. Do not run it from inside the zip.
  2. Double-click START-WINDOWS.bat.
     If Windows says "Windows protected your PC", choose "More info", then "Run anyway".
  3. The first start takes about 5 minutes, because it installs what it needs.
  4. Leave the black window open. It will also start by itself when you sign in to Windows.

MAC or LINUX
  Open a terminal in this folder and run:   ./start-mac-linux.sh
  Python 3.10 or newer is needed.

THEN
  Go back to HygieneIQ, Cameras. It shows "Camera link: working". Press "Add camera".

TO STOP
  Close the window. To stop it starting by itself, press Windows+R, type  shell:startup
  and delete "HygieneIQ camera link".

GOOD TO KNOW
  - Keep this folder private. link.json is the key to your restaurant's cameras.
  - Video stays in your restaurant. Only table states, blurred event pictures and, while you have the
    Cameras page open, a blurred live picture are sent.
  - Downloading the program again makes a new key, and this copy stops working.

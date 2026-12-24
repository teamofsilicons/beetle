# Advertising an iOS release

Beetle shows a dismissible update on the sign-in screen and above chats. It checks
`GET /api/get` when the screen becomes active, at most once an hour after a
successful check. The release must support the device's iOS version and have a
newer marketing version or a higher build number for the installed version.

After TestFlight has made a build available to the public testing group, run
`node tools/ios-release.mjs` from the iOS project. It uses the existing App Store
Connect credentials for read-only requests. It checks the public TestFlight link
configured by the live Beetle server, or the `BEETLE_IOS_URL` environment variable
when set. The script writes the latest externally available iOS build into
`../beetle/web/ios/version.json`. Review that file and include it in the web
deployment. Running the script before approval leaves the latest available
build in place.

The server skips expired TestFlight builds and releases whose link differs
from its configured `BEETLE_IOS_URL`. If distribution moves to the App Store,
set the link to the public Apple listing and provide the same manifest fields
from the released version, omitting `expiresAt`.

The web update suggestion uses the account's last phone check-ins. An older
client with no build number can be compared by its marketing version alone.

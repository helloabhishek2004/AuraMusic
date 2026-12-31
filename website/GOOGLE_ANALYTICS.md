# AuraMusic website analytics

The website uses the AuraMusic GA4 web stream for `https://listenwith-auramusic.vercel.app`. The default measurement ID is `G-TX8EQV2624`. A build can override it with `VITE_GA_MEASUREMENT_ID`. The Android and Windows apps have no dependency on this code.

## Collection and consent

The site loads the Google tag only on the production origin after the visitor chooses Allow. The visitor can change the choice from Analytics settings or the privacy page. Declining prevents loading the tag. Revoking consent clears the site's GA cookies and reloads the document. Advertising signals and personalization are disabled.

Each page has its own HTML document. The entry script sends one manual page view after initialization. Avoid adding another tag snippet to the HTML template. Web stream history-based enhanced measurement should be disabled if fragment navigation starts producing extra page views.

## Reports

| Event | Interpretation |
| --- | --- |
| download_apk | Click on a signed APK link. Marked as a key event. GitHub serves the file, so this cannot verify completed downloads or installs. |
| download_desktop | Click on the Windows installer, or a later Linux or Mac file. It has the same details as `download_apk`. |
| github_visit | Visit to a repository, release, issue or profile link |
| portfolio_visit | Visit to Abhishek’s portfolio |
| preview_select | Switch between showcase screens |
| faq_toggle | FAQ question opened or closed |
| share | Successful native share or clipboard copy |
| audio_play, audio_pause, track_skipped | Interactions with the website player or preview |

Use the event-scoped custom dimension **Website interaction location** (`interaction_location`) to group button placements such as `navbar`, `hero_cta`, `download_section` and `download_guide`. Keep GA's reserved `source` parameter for acquisition. Older data may contain component names in traffic-source reports. Filter the event name to `download_apk` when measuring download intent. Exclude demo interactions and generic file clicks.

## Release checks

1. Build the site and verify that the prerendered guides and landing page each have one entry script.
2. Confirm that declining sends no Google Analytics requests. In a consented browser, check the tag ID, one page view and interaction events in GA4 DebugView or Realtime.
3. Check that each APK link sends one `download_apk`, and each Windows link one `download_desktop`, with the expected version, filename and interaction location. The showcase's download icon should only fire `preview_download_click`.
4. Open another guide, confirm a fresh page view and revoke consent. Check that a reload no longer loads the tag.

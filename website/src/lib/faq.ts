export const questions = [
  ['What is AuraMusic?', 'AuraMusic is a free, ad-free Android music player by Abhishek S at Manjadikuru Studio. It plays songs stored on your phone, supports online listening and shows synced lyrics when available.'],
  ['Does AuraMusic have ads or require a subscription?', 'No. The player has no ads or subscription fees. You can play your own files without creating an account.'],
  ['Where can I get the official AuraMusic APK?', 'Use the Download page on this site. The APK comes from the helloabhishek2004/AuraMusic repository on GitHub, where you can also check release notes and file checksums.'],
  ['Can I listen offline?', 'Yes. Local files and completed downloads work offline. Streaming, online search and fetching new lyrics need an internet connection. Only download music you have permission to save.'],
  ['Which audio files can I play?', 'Open Local Library and allow access to audio files. AuraMusic can find MP3, FLAC, AAC and WAV files on your device. Playback depends on the codec your phone supports.'],
  ['Which devices can run AuraMusic?', 'The universal APK supports Android 7.0 and later. This project does not distribute an iPhone app.'],
  ['Why do some songs have no synced lyrics?', 'Timed lyrics depend on a match for the recording. A live version, remix or track with missing artist information may have no match.'],
  ['Can I view the source code?', 'Yes. Abhishek publishes the source on GitHub. Check the project terms before reusing or distributing the code.'],
  ['Is this the same as other apps called AuraMusic?', 'No. Several unrelated apps and projects use the name AuraMusic or Aura Music. This one is AuraMusic by Manjadikuru Studio, developed by Abhishek S. Its official sources are this website and the helloabhishek2004/AuraMusic repository on GitHub.'],
  ['How do I update AuraMusic without losing my library?', 'Back up your library first, then install the new APK over the current app. Do not uninstall the old version unless the release notes tell you to. Version 3.1.0 used a different signing key and needs the migration steps in the release notes.'],
  ['What does the AuraMusic backup include?', 'The backup saves playlists, likes, history, settings and music taste to Documents/AuraMusic/backup.json on your phone. Audio files are not included, so copy those separately.'],
] as const;

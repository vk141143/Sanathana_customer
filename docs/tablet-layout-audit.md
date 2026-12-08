# Tablet layout audit

Main routes: home, library, sadhana, music, pravachanalu, meditation, explore, profile, achievements (feature gated), festivals (list and detail hashes), notifications, auth. Navigation is state/hash based, not React Router.

Additional flows: splash; authentication journey (registration, login, recovery); scripture/chapter/sloka lists and reader; chanting categories, scripture reader, player, language, settings, history/favourites; music categories/albums/tracks/player/source information; speakers/albums/tracks/player; meditation library, guided player, script, silent timer and settings; healing stages; temple map; profile bookmarks/contact/sign-out/account deletion; gratitude; sadhana categories, sessions, progress, achievements and milestone sheets; notes, add task, japa and exit dialogs.

Findings: page shells capped at 430?560px; independent fixed headers/footers require matching widths; collection grids remain mobile sized; profile panel has fixed 410px width; reading prose needs a separate line-length limit; modal content needs viewport height limits. Existing viewport-fit=cover and Android configChanges already handle orientation, density, and screen size. No Android or backend changes required.

Strategy: tablet media rules require min-width and min-height of 600px, preserving phone landscape. Fluid page width with balanced margins; auto-fit collection grids; bounded prose/forms/players; safe-area-aware fixed controls.

## Component inventory inspected

- src/components/AchievementsView.tsx
- src/components/AddTaskModal.tsx
- src/components/audio/AlbumChantContent.tsx
- src/components/audio/AudioAlbumDetail.tsx
- src/components/audio/AudioAlbumsScreen.tsx
- src/components/audio/CompactMiniPlayer.tsx
- src/components/audio/DevotionalAudioView.tsx
- src/components/audio/GlobalAudioPlayer.tsx
- src/components/audio/MiniPlayer.tsx
- src/components/audio/MusicHomeScreen.tsx
- src/components/audio/musicUi.tsx
- src/components/audio/NowPlayingScreen.tsx
- src/components/audio/SourceInformationModal.tsx
- src/components/AuthView.tsx
- src/components/BottomNav.tsx
- src/components/chant/ChantArtwork.tsx
- src/components/chant/ChantAudio.tsx
- src/components/chant/ChantCard.tsx
- src/components/chant/ChantExperience.tsx
- src/components/chant/ChantExperienceContent.tsx
- src/components/chant/ChantHomeSection.tsx
- src/components/chant/ChantTranslationContent.tsx
- src/components/ContactView.tsx
- src/components/ContentSkeleton.tsx
- src/components/EmotionDetailView.tsx
- src/components/ExitConfirmationDialog.tsx
- src/components/ExploreView.tsx
- src/components/FestivalDetailView.tsx
- src/components/FestivalMediaView.tsx
- src/components/FestivalsListView.tsx
- src/components/GratitudeExperience.tsx
- src/components/GratitudeModal.tsx
- src/components/Header.tsx
- src/components/healing/AnimatedTextReveal.tsx
- src/components/healing/DevotionalImage.tsx
- src/components/healing/DivineExampleStep.tsx
- src/components/healing/EmotionHealingPage.tsx
- src/components/healing/GitaStep.tsx
- src/components/healing/HealingProgress.tsx
- src/components/healing/MantraStep.tsx
- src/components/healing/MeaningStep.tsx
- src/components/healing/OvercomeStep.tsx
- src/components/healing/WizardNavigation.tsx
- src/components/HomeHeroSequence.tsx
- src/components/HomeView.tsx
- src/components/InnerFlameGateway.tsx
- src/components/JapaCounterModal.tsx
- src/components/journey/AuthenticationJourney.tsx
- src/components/journey/DivineVoicePrompt.tsx
- src/components/journey/TextWizard.tsx
- src/components/JourneyView.tsx
- src/components/meditation/MeditationAlbumLibrary.tsx
- src/components/meditation/MeditationArtwork.tsx
- src/components/meditation/SilentMeditation.tsx
- src/components/MeditationView.tsx
- src/components/NotesModal.tsx
- src/components/NotificationsView.tsx
- src/components/PageContentBoundary.tsx
- src/components/pravachanalu/AlbumsScreen.tsx
- src/components/pravachanalu/PravachanaMiniPlayer.tsx
- src/components/pravachanalu/PravachanaPlayerScreen.tsx
- src/components/pravachanalu/SpeakersScreen.tsx
- src/components/pravachanalu/TrackListScreen.tsx
- src/components/PravachanaluView.tsx
- src/components/ProfileView.tsx
- src/components/SacredJourneyPath.tsx
- src/components/SacredMandala.tsx
- src/components/SacredScroll.tsx
- src/components/SacredScrollSurface.tsx
- src/components/sadhana/CustomerXpPanel.tsx
- src/components/sadhana/JapaMalaVisualization.tsx
- src/components/sadhana/PremiumProgressDashboard.tsx
- src/components/sadhana/ProgressDashboard.tsx
- src/components/sadhana/SadhanaPracticeCard.tsx
- src/components/sadhana/SadhanaVisuals.tsx
- src/components/sadhana/SpiritualGrowthPanel.tsx
- src/components/sadhana/SpiritualProgressDashboard.tsx
- src/components/sadhana/UnifiedProgress.tsx
- src/components/sadhana/UnifiedSadhanaContext.tsx
- src/components/sadhana/XpProgressPanel.tsx
- src/components/SadhanaPracticesView.tsx
- src/components/SadhanaTracker.tsx
- src/components/ScriptureReader.tsx
- src/components/SlokaAudioControl.tsx
- src/components/SplashModal.tsx
- src/components/TempleJourney.tsx
- src/components/TempleMapView.tsx
- src/components/TranslationAudioControl.tsx

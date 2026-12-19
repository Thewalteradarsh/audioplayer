import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useAppStore } from '../../store/useAppStore';
import { PlaylistImportManager, isSupportedPlaylistUrl } from '../../services/PlaylistImportManager';
import PlaylistCover from './PlaylistCover';
import { Download, X, CheckCircle, AlertCircle, Loader2, Minimize2, Play } from 'lucide-react';

export default function PlaylistImporter() {
  const navigate = useNavigate();
  const {
    isModalOpen,
    status,
    draftName,
    draftUrl,
    draftText,
    activePlaylistName,
    current,
    total,
    resolvedCount,
    failed,
    currentTrackLabel,
    error,
    completedPlaylist,
  } = useAppStore((s) => s.playlistImport);

  if (!isModalOpen) return null;

  const isFetchingUrl = status === 'FETCHING_URL';
  const isImporting = status === 'IMPORTING';
  const isCompleted = status === 'COMPLETED' && Boolean(completedPlaylist);
  const canStart =
    !isImporting &&
    (Boolean(draftText.trim()) || isSupportedPlaylistUrl(draftUrl));

  const handleClose = () => {
    useAppStore.getState().closeImporterModal();
  };

  const handleUrlChange = (value) => {
    useAppStore.getState().setImportDraft({
      draftUrl: value,
      error: '',
      ...(status === 'ERROR' ? { status: 'IDLE' } : {}),
    });
    if (!value.trim() && status === 'FETCHING_URL') {
      PlaylistImportManager.abortUrlFetch();
      return;
    }
    if (isSupportedPlaylistUrl(value)) {
      PlaylistImportManager.fetchPlaylistFromUrl(value).catch(() => {});
    }
  };

  const handleImport = () => {
    if (!canStart) return;
    PlaylistImportManager.startImport({
      name: draftName,
      url: draftUrl,
      text: draftText,
    });
  };

  const handleImportInBackground = () => {
    if (!canStart) return;
    PlaylistImportManager.startImport({
      name: draftName,
      url: draftUrl,
      text: draftText,
      minimizeOnStart: true,
    });
  };

  const handlePlayCompleted = () => {
    const tracks = completedPlaylist?.tracks || [];
    if (tracks.length > 0) {
      useAppStore.getState().playTrack(tracks[0], tracks);
    }
    useAppStore.getState().resetImportState(false);
  };

  const handleViewLibrary = () => {
    useAppStore.getState().resetImportState(false);
    navigate('/library');
  };

  const percent = total > 0 ? Math.min(100, Math.round((current / total) * 100)) : 0;

  return createPortal(
    <div
      className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[130] flex items-center justify-center p-3 sm:p-4"
      onClick={handleClose}
    >
      <div
        className="bg-[#121212] border border-[#282828] w-full max-w-lg rounded-2xl sm:rounded-xl shadow-2xl p-5 sm:p-6 relative flex flex-col max-h-[85dvh] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={handleClose}
          className="absolute top-4 right-4 text-grayText hover:text-white cursor-pointer z-10 p-1"
          aria-label={isImporting || isFetchingUrl ? 'Run import in background' : 'Close importer'}
          title={isImporting || isFetchingUrl ? 'Run in Background' : 'Close'}
        >
          {isImporting || isFetchingUrl ? <Minimize2 size={20} /> : <X size={22} />}
        </button>

        <div className="flex-shrink-0 pr-8">
          <h2 className="text-xl sm:text-2xl font-bold mb-1.5 flex items-center gap-2">
            <Download className="text-primary" size={22} /> Import Playlist
          </h2>
          <p className="text-grayText text-xs sm:text-sm mb-4">
            Paste a Spotify or JioSaavn playlist URL, or paste tracks (Song - Artist). Imports keep running in the background while you use the app.
          </p>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar pr-0.5">
          {error && (
            <div className="mb-3 text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-md px-3 py-2">
              {error}
            </div>
          )}

          {!isImporting && !isCompleted && (
            <div className="flex flex-col gap-3">
              <input
                type="text"
                className="w-full bg-[#1a1a1a] border border-[#333] rounded-md px-3 py-2.5 text-white text-sm focus:border-primary focus:outline-none placeholder-grayText/50"
                placeholder="Playlist Name"
                value={draftName}
                onChange={(e) => useAppStore.getState().setImportDraft({ draftName: e.target.value })}
              />

              <div className="relative flex gap-2">
                <input
                  type="text"
                  className="flex-1 min-w-0 bg-[#1a1a1a] border border-[#333] rounded-md p-3 pr-10 text-white text-sm focus:border-primary focus:outline-none placeholder-grayText/50"
                  placeholder="Enter Spotify or JioSaavn Playlist URL..."
                  value={draftUrl}
                  onChange={(e) => handleUrlChange(e.target.value)}
                />
                {isFetchingUrl ? (
                  <div className="flex items-center px-3 text-primary">
                    <Loader2 size={20} className="animate-spin" />
                  </div>
                ) : (
                  draftUrl.trim() && (
                    <button
                      type="button"
                      onClick={() => PlaylistImportManager.fetchPlaylistFromUrl(draftUrl).catch(() => {})}
                      className="px-3.5 rounded-md bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer flex-shrink-0 transition-colors"
                    >
                      Load
                    </button>
                  )
                )}
              </div>

              <textarea
                className="w-full h-28 sm:h-36 bg-[#1a1a1a] border border-[#333] rounded-md p-3 text-white text-sm custom-scrollbar focus:border-primary focus:outline-none placeholder-grayText/50 resize-none"
                placeholder={`Blinding Lights - The Weeknd\nShape of You - Ed Sheeran\n...`}
                value={draftText}
                onChange={(e) =>
                  useAppStore.getState().setImportDraft({
                    draftText: e.target.value,
                    ...(status === 'ERROR' ? { status: 'IDLE', error: '' } : {}),
                  })
                }
              />
            </div>
          )}

          {isImporting && (
            <div className="flex flex-col items-center justify-center py-6 gap-3 text-center">
              <div className="w-12 h-12 rounded-full border-4 border-[#282828] border-t-primary animate-spin"></div>
              <div>
                <p className="font-bold text-base sm:text-lg text-white">
                  Importing {activePlaylistName || 'Playlist'}
                </p>
                <p className="text-sm text-white/80 font-medium mt-0.5">
                  Matching track {current} of {total} ({resolvedCount} saved, {failed} skipped)
                </p>
                {currentTrackLabel && (
                  <p className="text-xs text-grayText truncate max-w-[300px] sm:max-w-[380px] mx-auto mt-1">
                    {currentTrackLabel}
                  </p>
                )}
              </div>
              <div className="w-full h-2 bg-[#282828] rounded-full mt-2 overflow-hidden">
                <div
                  className="h-full bg-primary transition-all duration-200"
                  style={{ width: `${percent}%` }}
                />
              </div>
              <p className="text-[11px] text-grayText mt-1">
                You can minimize this window and keep listening while songs import.
              </p>
            </div>
          )}

          {isCompleted && (
            <div className="flex flex-col items-center py-4 gap-3 text-center animate-in zoom-in duration-300">
              <CheckCircle size={48} className="text-green-500" />
              <h3 className="text-xl sm:text-2xl font-bold">Import Successful!</h3>
              <p className="text-grayText text-sm font-medium">
                {completedPlaylist.tracks.length} tracks matched and saved to "{completedPlaylist.name}".
              </p>

              {failed > 0 && (
                <p className="text-xs sm:text-sm text-yellow-500 flex items-center justify-center gap-1 bg-yellow-500/10 py-2 px-3 rounded-md w-full">
                  <AlertCircle size={14} /> {failed} tracks were skipped due to missing streams or filter rules.
                </p>
              )}

              <div className="w-36 h-36 sm:w-40 sm:h-40 mt-2 mb-1">
                <PlaylistCover tracks={completedPlaylist.tracks} />
              </div>
            </div>
          )}
        </div>

        {!isImporting && !isCompleted && (
          <div className="flex-shrink-0 pt-3 flex flex-col sm:flex-row gap-2">
            <button
              type="button"
              disabled={!canStart}
              onClick={handleImportInBackground}
              className={`flex-1 py-3 px-4 rounded-full font-bold text-sm transition-all ${
                canStart
                  ? 'bg-primary text-black hover:scale-[1.02] cursor-pointer'
                  : 'bg-[#2a2a2a] text-[#777] cursor-not-allowed'
              }`}
            >
              {isFetchingUrl ? 'Import in Background' : 'Start Background Import'}
            </button>
            <button
              type="button"
              disabled={!canStart}
              onClick={handleImport}
              className={`py-3 px-4 rounded-full font-bold text-sm transition-colors ${
                canStart
                  ? 'bg-[#242424] hover:bg-[#303030] text-white cursor-pointer'
                  : 'bg-[#1e1e1e] text-[#666] cursor-not-allowed hidden sm:block'
              }`}
            >
              Watch Progress
            </button>
          </div>
        )}

        {isImporting && (
          <div className="flex-shrink-0 pt-3 flex flex-col sm:flex-row gap-2">
            <button
              type="button"
              onClick={handleClose}
              className="flex-1 py-3 rounded-full bg-primary text-black font-bold text-sm hover:scale-[1.02] transition-transform cursor-pointer flex items-center justify-center gap-2"
            >
              <Minimize2 size={16} /> Continue Using App
            </button>
            <button
              type="button"
              onClick={() => PlaylistImportManager.cancelImport({ keepResolved: resolvedCount > 0 })}
              className="py-3 px-4 rounded-full bg-[#282828] hover:bg-red-500/20 hover:text-red-300 text-white font-bold text-sm transition-colors cursor-pointer"
            >
              {resolvedCount > 0 ? `Stop & Save (${resolvedCount})` : 'Cancel'}
            </button>
          </div>
        )}

        {isCompleted && (
          <div className="flex-shrink-0 pt-3 flex flex-col sm:flex-row gap-2">
            <button
              type="button"
              onClick={handlePlayCompleted}
              className="flex-1 py-3 rounded-full bg-primary text-black font-bold text-sm hover:scale-[1.02] transition-transform cursor-pointer flex items-center justify-center gap-2"
            >
              <Play size={16} className="fill-current" /> Play Now
            </button>
            <button
              type="button"
              onClick={handleViewLibrary}
              className="py-3 px-4 rounded-full bg-[#282828] text-white font-bold text-sm hover:bg-[#333] transition-colors cursor-pointer"
            >
              View Library
            </button>
            <button
              type="button"
              onClick={() => useAppStore.getState().resetImportState(true)}
              className="py-3 px-4 rounded-full bg-[#1e1e1e] text-grayText hover:text-white font-bold text-sm transition-colors cursor-pointer"
            >
              New
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}

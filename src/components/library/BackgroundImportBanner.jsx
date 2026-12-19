import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useAppStore } from '../../store/useAppStore';
import { PlaylistImportManager } from '../../services/PlaylistImportManager';
import { Loader2, CheckCircle2, AlertCircle, Play, X } from 'lucide-react';

export default function BackgroundImportBanner() {
  const navigate = useNavigate();
  const hasCurrentTrack = useAppStore((s) => Boolean(s.playbackState.currentTrack));
  const {
    isModalOpen,
    status,
    activePlaylistName,
    current,
    total,
    resolvedCount,
    currentTrackLabel,
    error,
    completedPlaylist,
  } = useAppStore((s) => s.playlistImport);

  if (isModalOpen) return null;
  if (!['FETCHING_URL', 'IMPORTING', 'COMPLETED', 'ERROR'].includes(status)) {
    return null;
  }

  const percent = total > 0 ? Math.min(100, Math.round((current / total) * 100)) : 0;

  const positionClass = hasCurrentTrack
    ? 'bottom-[calc(8.75rem+env(safe-area-inset-bottom))] md:bottom-[88px]'
    : 'bottom-[calc(4.6rem+env(safe-area-inset-bottom))] md:bottom-6';

  const handlePlayCompleted = (e) => {
    e.stopPropagation();
    const tracks = completedPlaylist?.tracks || [];
    if (tracks.length > 0) {
      useAppStore.getState().playTrack(tracks[0], tracks);
    }
    useAppStore.getState().resetImportState(false);
  };

  const handleViewLibrary = (e) => {
    e.stopPropagation();
    useAppStore.getState().resetImportState(false);
    navigate('/library');
  };

  return createPortal(
    <div
      role="status"
      aria-live="polite"
      onClick={() => useAppStore.getState().openImporterModal()}
      className={`fixed ${positionClass} left-2 right-2 md:left-auto md:right-6 md:w-[360px] z-[70] bg-[#1c1c1c]/95 backdrop-blur-lg border ${
        status === 'COMPLETED'
          ? 'border-primary/40'
          : status === 'ERROR'
          ? 'border-red-500/40'
          : 'border-white/10'
      } rounded-xl shadow-[0_12px_32px_rgba(0,0,0,0.75)] overflow-hidden cursor-pointer hover:bg-[#242424] transition-colors`}
    >
      <div className="flex items-center gap-3 px-3.5 py-2.5">
        {status === 'COMPLETED' ? (
          <CheckCircle2 size={20} className="text-primary flex-shrink-0" />
        ) : status === 'ERROR' ? (
          <AlertCircle size={20} className="text-red-400 flex-shrink-0" />
        ) : (
          <Loader2 size={20} className="text-primary animate-spin flex-shrink-0" />
        )}

        <div className="min-w-0 flex-1">
          {status === 'FETCHING_URL' && (
            <>
              <p className="text-xs font-bold text-white truncate">Reading playlist link...</p>
              <p className="text-[11px] text-grayText truncate">Fetching track list in background</p>
            </>
          )}

          {status === 'IMPORTING' && (
            <>
              <p className="text-xs font-bold text-white truncate">
                Importing {activePlaylistName || 'Playlist'} ({current}/{total})
              </p>
              <p className="text-[11px] text-grayText truncate">
                {resolvedCount} matched {currentTrackLabel ? `• ${currentTrackLabel}` : ''}
              </p>
            </>
          )}

          {status === 'COMPLETED' && (
            <>
              <p className="text-xs font-bold text-white truncate">
                {completedPlaylist?.name || activePlaylistName} Ready
              </p>
              <p className="text-[11px] text-grayText truncate">
                {completedPlaylist?.tracks?.length || resolvedCount} tracks saved to Library
              </p>
            </>
          )}

          {status === 'ERROR' && (
            <>
              <p className="text-xs font-bold text-white truncate">Import Failed</p>
              <p className="text-[11px] text-red-400 truncate">{error || 'Could not resolve tracks'}</p>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5 flex-shrink-0" onClick={(e) => e.stopPropagation()}>
          {status === 'COMPLETED' && (completedPlaylist?.tracks?.length || 0) > 0 && (
            <>
              <button
                type="button"
                onClick={handlePlayCompleted}
                className="px-2.5 py-1 rounded-full bg-primary text-black text-[11px] font-bold flex items-center gap-1 hover:scale-105 transition-transform cursor-pointer"
              >
                <Play size={11} className="fill-current" /> Play
              </button>
              <button
                type="button"
                onClick={handleViewLibrary}
                className="px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 text-white text-[11px] font-semibold cursor-pointer"
              >
                Library
              </button>
            </>
          )}

          {(status === 'FETCHING_URL' || status === 'IMPORTING') && (
            <button
              type="button"
              aria-label="Cancel background import"
              title="Stop Import"
              onClick={() => PlaylistImportManager.cancelImport({ keepResolved: true })}
              className="p-1 text-grayText hover:text-white cursor-pointer"
            >
              <X size={16} />
            </button>
          )}

          {(status === 'COMPLETED' || status === 'ERROR') && (
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => useAppStore.getState().resetImportState(false)}
              className="p-1 text-grayText hover:text-white cursor-pointer"
            >
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      {(status === 'IMPORTING' || status === 'FETCHING_URL') && (
        <div className="w-full h-1 bg-white/10">
          <div
            className="h-full bg-primary transition-all duration-200"
            style={{ width: status === 'FETCHING_URL' ? '25%' : `${percent}%` }}
          />
        </div>
      )}
    </div>,
    document.body
  );
}

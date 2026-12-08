import { useState } from "react";
import * as api from "../../services/badmintonApi";
import ConfirmDialog from "../common/ConfirmDialog";
import "./HostGameActions.css";
import Notice from "../common/Notice";

// The host's Cancel Game button and its confirmation, the same on Game
// Details and Manage Players. Games are cancelled, never deleted: a
// cancelled game stays in everyone's history.
//   Nobody else in the game: cancel any time (nobody is told, and it does
//                            not count as a late cancellation).
//   Others in the game:      until 4 hours before the start; inside that
//                            the button is disabled with the reason.
//   game:        from api.getGame (canManage, hostActions, status, startsAt)
//   onCancelled: after a cancel (reload, show a notice)
function HostGameActions({ game, onCancelled }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const status = String(game?.status || "").toLowerCase();
  const startsAt = game?.startsAt ? new Date(game.startsAt) : null;
  const beforeStart = startsAt ? startsAt > new Date() : false;
  const actions = game?.hostActions || {};
  const hasPlayers = Boolean(actions.hasPlayers);
  const canCancel = Boolean(game?.canManage && actions.canCancel);
  const cancelBlocked = Boolean(
    game?.canManage &&
    !canCancel &&
    hasPlayers &&
    ["open", "full"].includes(status) &&
    beforeStart,
  );
  const lateCancel =
    actions.cancelIsLateFrom &&
    new Date() >= new Date(actions.cancelIsLateFrom);

  const confirm = async () => {
    setBusy(true);
    setError("");
    try {
      await api.cancelGame(game.id, reason);
      setOpen(false);
      setReason("");
      await onCancelled?.();
    } catch (e) {
      setError(e.message || "That did not work. Try again.");
      setOpen(false);
    } finally {
      setBusy(false);
    }
  };

  if (!canCancel && !cancelBlocked) return null;

  return (
    <>
      <Notice reveal>{error}</Notice>
      <button
        type="button"
        className="danger-button"
        disabled={cancelBlocked}
        onClick={() => setOpen(true)}
      >
        Cancel Game
      </button>
      {cancelBlocked && (
        <p className="danger-fineprint">
          Games can't be cancelled within 4 hours of the start. Let your players
          know directly if you can't make it.
        </p>
      )}

      <ConfirmDialog
        open={open}
        title="Cancel this game?"
        message={
          hasPlayers
            ? "Everyone in the game will be told it is cancelled. It stays in their history as cancelled."
            : "Nobody else has joined, so nobody needs to be told. It stays in your history as cancelled."
        }
        warning={
          hasPlayers && lateCancel
            ? "The game starts within 24 hours, so cancelling now counts as a late cancellation and lowers your reliability."
            : null
        }
        confirmLabel="Cancel Game"
        cancelLabel="Keep game"
        tone="danger"
        busy={busy}
        onConfirm={confirm}
        onCancel={() => setOpen(false)}
      >
        {hasPlayers && (
          <textarea
            aria-label="Reason (optional)"
            placeholder="Reason for your players (optional)"
            maxLength={300}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        )}
      </ConfirmDialog>
    </>
  );
}

export default HostGameActions;

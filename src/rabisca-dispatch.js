'use strict';

/**
 * Dispatcher compartilhado entre WebSocket (/ws) e API HTTP (/api/rabisca/action)
 * para manter estados, tracos e regras de Rabisca Ai! sincronizados em todas as TVs.
 */
function dispatchRabiscaMessage(engine, msg, hooks = {}) {
  const onError = hooks.onError || (() => {});
  const onBroadcast = hooks.onBroadcast || (() => {});
  const onStrokeBump = hooks.onStrokeBump || (() => {});
  const excludeSender = hooks.excludeSender || null;

  if (!msg || typeof msg.type !== 'string') {
    return { ok: false, error: 'Mensagem invalida.' };
  }

  let res = { ok: true };

  switch (msg.type) {
    case 'add_player':
      res = engine.addPlayer(msg.name);
      break;
    case 'rename_player':
      res = engine.renamePlayer(msg.playerId, msg.name);
      break;
    case 'remove_player':
      res = engine.removePlayer(msg.playerId);
      break;
    case 'update_settings':
      engine.updateSettings(msg.settings);
      break;
    case 'drawing_teams':
      res = engine.configureTeams(msg.mode, msg.names);
      break;
    case 'drawing_team':
      res = engine.chooseTeam(msg.playerId, msg.team);
      break;
    case 'add_custom_word':
      res = engine.addCustomWord(msg.word, msg.difficulty);
      break;
    case 'remove_custom_word':
      res = engine.removeCustomWord(msg.word, msg.difficulty);
      break;
    case 'start_game':
      res = engine.startGame();
      if (res.ok) onStrokeBump();
      break;
    case 'choose_difficulty':
      res = engine.chooseDifficulty(msg.difficulty);
      break;
    case 'swap_word':
      res = engine.swapWord();
      break;
    case 'begin_drawing':
      res = engine.beginDrawing();
      if (res.ok) {
        onStrokeBump();
        onBroadcast({ type: 'canvas_clear' });
      }
      break;
    case 'trigger_guessed':
      res = engine.triggerGuessed();
      break;
    case 'cancel_guessed':
      res = engine.cancelGuessed();
      break;
    case 'confirm_guesser':
      res = engine.confirmGuesser(msg.guesserId);
      break;
    case 'skip_turn':
      res = engine.skipTurn();
      break;
    case 'next_turn':
      res = engine.nextTurn();
      if (res.ok) {
        onStrokeBump();
        onBroadcast({ type: 'canvas_clear' });
      }
      break;
    case 'end_match':
      engine.endMatchNow();
      break;
    case 'back_to_lobby':
      engine.backToLobby();
      onStrokeBump();
      onBroadcast({ type: 'canvas_clear' });
      break;
    case 'stroke_start': {
      const stroke = engine.startStroke(msg.stroke || {});
      if (stroke) {
        onStrokeBump();
        onBroadcast({ type: 'stroke_start', stroke }, excludeSender);
      }
      break;
    }
    case 'stroke_points': {
      const delta = engine.appendStrokePoints(msg.strokeId, msg.points);
      if (delta) {
        onStrokeBump();
        onBroadcast({ type: 'stroke_points', strokeId: delta.strokeId, points: delta.points }, excludeSender);
      }
      break;
    }
    case 'canvas_undo':
      if (engine.undoStroke()) {
        onStrokeBump();
        onBroadcast({ type: 'canvas_sync', strokes: engine.strokes });
      }
      break;
    case 'canvas_clear':
      if (engine.clearCanvas()) {
        onStrokeBump();
        onBroadcast({ type: 'canvas_clear' });
      }
      break;
    default:
      res = { ok: false, error: `Acao desconhecida: ${msg.type}` };
      break;
  }

  if (res && !res.ok && res.error) {
    onError(res.error);
  }
  return res;
}

module.exports = {
  dispatchRabiscaMessage,
};

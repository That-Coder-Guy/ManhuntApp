import { IonIcon } from '@ionic/react';
import { chevronForwardOutline, playCircleOutline } from 'ionicons/icons';
import Avatar from '../components/Avatar';
import { formatClock, RESULT_TEXT } from '../utils/game';
import { playerName } from '../utils/players';

const WINNERS = { all_found: 'seeker', time_up: 'hider' };

/** The end of a game: who won, in their colour, who was found and when, and the way into the replay */
function NewResults({ game, players, avatars, onReplay })
{
    const reason = game?.result?.reason;
    // "Everyone was found. Seekers win.": the last sentence is the headline
    const words = (RESULT_TEXT[reason] ?? 'The game has ended.').split('. ');
    const headline = words.pop();
    const played = game?.ended_at && game?.head_start_ends_at ? Math.max(0, game.ended_at - game.head_start_ends_at) : 0;
    const found = game?.found ?? [];
    // Someone who has left is listed under the name they left with
    const nameOf = (one) => playerName(players.find((p) => p.player_id === one.player_id) ?? one);

    return (
        <div className="nd-results" data-testid="game-over">
            <div className="nd-results-scroll">
                <p className={`nd-result nd-result--${WINNERS[reason] ?? 'none'}`} data-testid="game-over-result">
                    {words.length > 0 && <span className="nd-result-why">{words.join('. ')}. </span>}
                    <span className="nd-result-who">{headline}</span>
                </p>
                <p className="nd-meta">Played {formatClock(played)}</p>
                {found.length > 0 && (
                    <>
                        <h2 className="nd-section">Found</h2>
                        <ol className="nd-found" data-testid="found-list">
                            {found.map((one) => (
                                <li key={one.player_id}>
                                    <Avatar name={nameOf(one)} src={avatars[one.player_id]} />
                                    <span className="nd-name found-list-name">{nameOf(one)}</span>
                                    {/* When, on the game clock (from the seekers' release) */}
                                    <span className="nd-found-time found-list-time">{formatClock(Math.max(0, one.at - game.head_start_ends_at))}</span>
                                </li>
                            ))}
                        </ol>
                    </>
                )}
            </div>
            <div className="nd-context">
                <button type="button" className="nd-context-btn nd-context-btn--wide" data-testid="replay-row" onClick={onReplay}>
                    <IonIcon icon={playCircleOutline} aria-hidden="true" />
                    Match replay
                    <IonIcon className="nd-chevron" icon={chevronForwardOutline} aria-hidden="true" />
                </button>
            </div>
        </div>
    );
}

export default NewResults;

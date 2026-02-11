import { useState } from 'react';
import './App.css';
import { HLSPlayer } from './components/HLSPlayer';
import { MP4HLSPlayer } from './components/MP4HLSPlayer';

type PlayerType = 'hls' | 'mp4hls' | 'mp4seq';

function App() {
  const [playerType, setPlayerType] = useState<PlayerType>('hls');

  return (
    <div className="app">
      <h1>HLS Video Player Demo</h1>
      
      <div className="player-selector">
        <button
          className={playerType === 'hls' ? 'active' : ''}
          onClick={() => setPlayerType('hls')}
        >
          HLS + TS
        </button>
        <button
          className={playerType === 'mp4hls' ? 'active' : ''}
          onClick={() => setPlayerType('mp4hls')}
        >
          HLS + MP4
        </button>
      </div>

      <div className="player-description">
        {playerType === 'hls' && (
          <p>
            <strong>HLS + TS Files:</strong> Requires server to generate the .ts files (remux operation, fast to generate from mp4)
          </p>
        )}
        {playerType === 'mp4hls' && (
          <p>
            <strong>HLS + MP4 Files:</strong> Everything is done on the front end. Converts MP4 to fMP4 using mp4box.js,
            Plays via hls.js.
          </p>
        )}
      </div>

      {playerType === 'hls' && <HLSPlayer configUrl="/clips2/clips.json" />}
      {playerType === 'mp4hls' && <MP4HLSPlayer configUrl="/clips2/clips.json" />}
    </div>
  );
}

export default App;

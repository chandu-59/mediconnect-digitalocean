import React from "react";

// The hand, head and eyes move independently around their own pivots.
export default function BabyDoctor() {
  return (
    <svg viewBox="0 0 128 120" aria-hidden="true" focusable="false" fill="none"
      stroke="#39283c" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
      <defs>
        <radialGradient id="doc-skin" cx=".44" cy=".34" r=".69">
          <stop stopColor="#ffe2b7" />
          <stop offset=".75" stopColor="#ffc693" />
          <stop offset="1" stopColor="#fa976f" />
        </radialGradient>
        <linearGradient id="doc-hair" x2="0" y2="1">
          <stop stopColor="#834437" />
          <stop offset="1" stopColor="#37213a" />
        </linearGradient>
        <linearGradient id="doc-coat" x2=".3" y2="1">
          <stop offset=".4" stopColor="#fff" />
          <stop offset="1" stopColor="#b6ddff" />
        </linearGradient>
        <linearGradient id="doc-blue" x2=".5" y2="1">
          <stop stopColor="#50e5ea" />
          <stop offset="1" stopColor="#0084b5" />
        </linearGradient>
      </defs>
      <g className="doctor-peek">
        <g className="doctor-wave">
          <path fill="url(#doc-skin)" d="M23 91C14 85 9 79 9 73c0-4 4-5 6-1l2 3-3-11c-1-5 5-6 6-2l3 9-1-10c0-5 6-5 6 0l1 11c2-5 6-6 7-2 1 6-3 11-2 16Z" />
          <path d="M31 74q-6 1-6 7" stroke="#ce7159" strokeWidth="2" />
          <path fill="url(#doc-coat)" d="M51 94 34 83l-14 9q8 22 35 24Z" />
          <path fill="#fff" d="M17 90 34 80l4 8-17 10Z" />
        </g>
        <path fill="url(#doc-coat)" d="M30 119q1-30 32-36h23q30 2 34 36Z" />
        <path fill="url(#doc-blue)" d="m56 88 17 31 16-31Z" />
        <path fill="#fff" stroke="#6386ac" strokeWidth="1.8" d="m52 89-6 12 10 1-4 6 16 10-12-30m36 1 7 11-10 2 4 5-16 11 11-30" />
        <path d="M55 89c-10 13-10 25 1 25s10-11 5-16m25-11q12 5 11 20" stroke="#154974" strokeWidth="4.5" />
        <circle cx="97" cy="108" r="7" fill="#efffff" stroke="#154974" />
        <circle cx="97" cy="108" r="3.6" fill="#13a8bd" stroke="none" />
        <g className="doctor-head">
          <path fill="url(#doc-hair)" d="M31 58C22 36 38 15 60 14 56 5 73 2 80 10c5-3 14-1 16 7q23 6 18 42Z" />
          <path fill="url(#doc-skin)" d="M34 53C20 48 21 72 35 70 39 96 101 99 109 70 123 70 122 48 109 53 99 16 45 16 34 53Z" />
          <path d="M29 59q4 0 4 5m81-5q-4 0-4 5" stroke="#d4705d" strokeWidth="2.5" />
          <path fill="url(#doc-hair)" d="M31 54q7-1 12-16l48-7q6 16 20 24l3-12q-18-45-83-7Z" />
          <path fill="#fff" d="M29 42q39-19 86 1l-1-10Q73 11 31 31Z" />
          <path fill="url(#doc-hair)" d="M62 19C73 3 97 11 96 25c-1 16-22 22-30 12-6-9 6-17 12-11 4 4-1 9-4 6" />
          <path d="M66 14q4-4 11-3m7 6q7 2 7 7" stroke="#bf7953" strokeWidth="3" />
          <circle cx="46" cy="32" r="15" fill="#fff" />
          <circle cx="46" cy="32" r="12" fill="url(#doc-blue)" stroke="none" />
          <path d="M46 25v14m-7-7h14" stroke="#fff" strokeWidth="5" />
          <path d="M43 51q5-5 10-3m29 0q6-2 10 3" stroke="#824332" />
          <g fill="#f88179" opacity=".8" stroke="none">
            <ellipse cx="44" cy="71" rx="8" ry="4.5" />
            <ellipse cx="95" cy="71" rx="8" ry="4.5" />
          </g>
          <g className="doctor-eyes" stroke="none">
            {[52, 86].map(x => (
              <g key={x} transform={`translate(${x} 61)`}>
                <ellipse rx="7" ry="8.5" fill="#301d32" />
                <path d="M-4 4q4 5 8 0" stroke="#996042" strokeWidth="2.4" />
                <circle cx="-2" cy="-3" r="2.8" fill="white" />
                <circle cx="3.2" cy="1" r="1.2" fill="white" />
              </g>
            ))}
          </g>
          <path d="M67 66q2-1 4 .5" stroke="#ec926a" strokeWidth="2.3" />
          <path fill="#631d36" d="M60 72q9 2 18 0c-2 13-16 13-18 0Z" />
          <path d="M64 78q5-5 10 0-4 6-10 0Z" fill="#ff8291" stroke="none" />
        </g>
        <g className="doctor-stars" fill="#ffce45" stroke="#ffad24" strokeWidth="1.3">
          <path d="M15 33q1 9 8 10-7 1-8 10-1-9-8-10 7-1 8-10Z" />
          <path d="M111 7q1 6 6 7-5 1-6 7-1-6-6-7 5-1 6-7Z" />
        </g>
      </g>
    </svg>
  );
}

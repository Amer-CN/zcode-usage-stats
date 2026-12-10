const fs = require('node:fs');
const trace = process.env.CARD_GATE_TRACE;
if (trace) fs.appendFileSync(trace, JSON.stringify({ phase: process.argv[2], reactDir: process.env.REACT_DIR || '', cardReactDir: process.env.CARD_REACT_DIR || '' }) + '\n');

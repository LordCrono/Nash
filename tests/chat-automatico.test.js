const fs=require('fs'),assert=require('assert');
const h=fs.readFileSync('index.html','utf8'),a=fs.readFileSync('App.js','utf8');
assert(!h.includes('key-gemini')&&!h.includes('aistudio'),'sem pedido de chave na UI');
assert(h.includes('Automático, sem chave'),'texto automático');
assert(a.includes('hasToken()'),'chat CORE automático logado');
console.log('chat-automatico 3/3');

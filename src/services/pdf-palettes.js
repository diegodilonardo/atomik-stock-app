const palettes = {
  classic: {navy:'#162f48',blue:'#14669a',modules:'#164d91',singles:'#08705c',header:'#dfedf8',body:'#f1f6fa',rule:'#afc3d1'},
  mono: {navy:'#000000',blue:'#222222',modules:'#000000',singles:'#484848',header:'#dedede',body:'#f5f5f5',rule:'#888888',highlight:'#e0e0e0',markedInk:'#000000'},
  montagne: {navy:'#000000',blue:'#b20812',modules:'#000000',singles:'#c00813',header:'#e6e6e6',body:'#f6f6f6',rule:'#bbbbbb',highlight:'#ffe8e9',markedInk:'#860710',accent:'#FB0411'},
  '47street': {navy:'#17141b',blue:'#a00955',modules:'#17141b',singles:'#bd0061',header:'#f9dcec',body:'#fff5fa',rule:'#ce90b0',highlight:'#fce2f1',markedInk:'#790343'},
  wine: {navy:'#46152a',blue:'#842346',modules:'#842346',singles:'#474349',header:'#efdee4',body:'#faf5f6',rule:'#c6a7b1'},
  forest: {navy:'#172e29',blue:'#18614b',modules:'#18614b',singles:'#38404a',header:'#daeee6',body:'#f2f8f5',rule:'#9bbdaf'}
};

function pdfPalette(key='classic') {
  if (typeof key !== 'string' || !Object.hasOwn(palettes,key)) {
    throw Object.assign(new Error('Paleta de PDF inválida'), {status:400});
  }
  return {highlight:'#fff0cd',markedInk:'#914400',...palettes[key]};
}
module.exports = {pdfPalette};

window.paisesQRImage = function (target) {
  const qr = module.exports.generateQRMatrix(target);
  const margin = 4;
  const pixelsPerModule = 12;
  const side = (qr.size + 2 * margin) * pixelsPerModule;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = side;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, side, side);
  ctx.fillStyle = '#000000';
  for (let row = 0; row < qr.size; row++) {
    for (let column = 0; column < qr.size; column++) {
      if (qr.matrix[row][column]) {
        ctx.fillRect((column + margin) * pixelsPerModule, (row + margin) * pixelsPerModule,
          pixelsPerModule, pixelsPerModule);
      }
    }
  }
  return canvas.toDataURL('image/png');
};

PDF Carimbo — Editor (local)

Resumo
- Aplicação web para carregar PDFs e imagens, aplicar carimbos (stamps) e exportar um PDF final.
- Suporta formatos padronizados (A4, Letter, Legal, A3) ou custom (px), e opção de exportar mantendo o tamanho original.

Principais arquivos
- `index.html` — interface e controles
- `styles.css` — estilos
- `script.js` — lógica (upload, renderização, edição, export)

Como usar
1. Abra `index.html` em um navegador moderno (Chrome/Edge/Firefox).
2. Use "Selecionar arquivos" ou arraste PDFs/imagens para a área de upload.
3. A galeria exibirá miniaturas (thumbnails). Se um carimbo for aplicado a uma página, a miniatura exibirá uma pré-visualização com o carimbo sobreposto.
4. Configure o carimbo em "Configuração do Carimbo": carregue uma imagem/PDF, ajuste tamanho, opacidade, rotação e posição.
5. Selecione páginas na galeria (checkboxes) e clique "Aplicar a páginas selecionadas" para atribuir o carimbo em lote.
6. Para ajustes por página, clique na miniatura para abrir o editor: arraste o carimbo, ajuste controles e clique "Salvar".
7. Escolha o formato de página no seletor (A4/Letter/Legal/A3/Personalizado). Para personalizado, informe largura/altura em pixels.
8. Em "Exportar como", escolha "Padronizar para formato selecionado" ou "Manter tamanho original" e clique "Exportar PDF".

Testes manuais recomendados
- Upload de arquivos: carregar PDF (múltiplas páginas) e JPG/PNG e verificar miniaturas correspondentes.
- Seleção: marcar páginas individualmente, usar "Selecionar todas" e "Desselecionar".
- Rotação: aplicar ↺ / ↻ nas miniaturas e checar perda de qualidade (should remain crisp).
- Exclusão: excluir uma página e verificar que a ordem/índice do editor se atualiza.
- Reordenação: arrastar miniaturas para reordenar e verificar ordem no export.
- Zoom: abrir modal (🔍) e utilizar slider e +/- para ver zoom sem artefatos extremos.
- Upload de carimbo: carregar imagem e PDF (primeira página do PDF) e ver preview em `#stamp-preview`.
- Batch apply: selecionar páginas e aplicar carimbo em lote; depois abrir editor para uma página aplicada e verificar valores.
- Editor: mover carimbo (arrastar), ajustar tamanho/opacidade/rotação, salvar e reabrir para confirmar persistência.
- Export (standard): selecionar A4 e exportar — ver páginas no PDF com tamanho correto, carimbos posicionados/rotacionados com opacidade.
- Export (original): exportar com "Manter tamanho original" e verificar dimensões por página.

Notas técnicas e limitações
- jsPDF is used with `unit: 'px'`. Page sizes are handled in pixels to preserve raster fidelity. Very large page dimensions may hit memory/browser limits.
- Stamp images are rasterized for preview and export. Vector stamps (PDF content) are rasterized using PDF.js (first page of PDF).
- Custom positions are stored relative to the standardized page canvas; the exporter maps them proportionally when switching modes.
- The gallery thumbnails composite stamp preview for a quick visual cue; thumbnails are raster previews only.

Sugestões futuras
- Persist project state to `localStorage` (pages, stamps, order) for session restore.
- Bake stamp overlays into thumbnails on generation to avoid extra async loads.
- Add undo/redo for per-page edits.

If you want, I can now:
- Add `localStorage` save/load to persist the current project automatically.
- Implement thumbnail baked images saved to disk (download project snapshot).
- Add keyboard shortcuts and improved accessibility.


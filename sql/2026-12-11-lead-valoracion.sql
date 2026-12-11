-- 11/12/2026 · Valoración de cada caso: lo que dice la IA y lo que decide el despacho (columnas «Caso», «Según la IA» y «Según el despacho» del panel).
-- Idempotente: se puede ejecutar más de una vez. Solo añade columnas que admiten vacío, así que no bloquea ni cambia las filas que ya hay.
-- Hay que ejecutarlo ANTES de desplegar la versión que lo usa: el panel y las consultas de leads leen estas columnas.

-- Lo que rellena la IA al guardar un lead (y el script del histórico).
ALTER TABLE eliasymunozabogados_leads ADD COLUMN IF NOT EXISTS caso_resumen TEXT;            -- una frase que resume el caso
ALTER TABLE eliasymunozabogados_leads ADD COLUMN IF NOT EXISTS caso_area TEXT;               -- tipo de derecho (clave de lib/valoracion.ts)
ALTER TABLE eliasymunozabogados_leads ADD COLUMN IF NOT EXISTS ia_acepta BOOLEAN;            -- Sí / No según la IA; NULL = sin valorar o sin caso
ALTER TABLE eliasymunozabogados_leads ADD COLUMN IF NOT EXISTS ia_motivo TEXT;               -- por qué la IA dice Sí o No
ALTER TABLE eliasymunozabogados_leads ADD COLUMN IF NOT EXISTS ia_valorado_at TIMESTAMPTZ;   -- NULL = la IA aún no lo ha valorado

-- Lo que marca el despacho en el panel. NULL = N/A.
ALTER TABLE eliasymunozabogados_leads ADD COLUMN IF NOT EXISTS despacho_acepta BOOLEAN;
ALTER TABLE eliasymunozabogados_leads ADD COLUMN IF NOT EXISTS despacho_nota TEXT;
ALTER TABLE eliasymunozabogados_leads ADD COLUMN IF NOT EXISTS despacho_valorado_at TIMESTAMPTZ;

-- Para que el script del histórico encuentre rápido los leads sin valorar.
CREATE INDEX IF NOT EXISTS eliasymunozabogados_leads_sin_valorar_idx
  ON eliasymunozabogados_leads (id) WHERE ia_valorado_at IS NULL;

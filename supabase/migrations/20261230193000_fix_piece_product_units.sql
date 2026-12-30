-- Conservative unit correction for catalog products that were saved as kg
-- because invoice import defaulted every new product to kg.
-- Only rewrite rows whose current unit is kg AND whose name clearly indicates
-- pieces, packs, or bottle/can volumes. Names that include a sold weight
-- (kg / kilo / g / gr) are left unchanged.
--
-- Preview the rows this migration would change:
-- SELECT id, name, unit
-- FROM public.products
-- WHERE unit = 'kg'
--   AND name ~* '(\d+\s*cl\M|\d+\s*ml\M|\(un\)|\mx\s*\d+|\*\s*\d+|\d+\s*(uds?|pz|unid))'
--   AND name !~* '\d+([.,]\d+)?\s*(kg|kilos?|kilogrammi?)\M'
--   AND name !~* '\d+([.,]\d+)?\s*(grs?|g)\M'
-- ORDER BY name;
--
-- Do not apply automatically from the app. Review the preview, then run this file.

UPDATE public.products
SET
  unit = 'pz',
  updated_at = now()
WHERE unit = 'kg'
  AND name ~* '(\d+\s*cl\M|\d+\s*ml\M|\(un\)|\mx\s*\d+|\*\s*\d+|\d+\s*(uds?|pz|unid))'
  AND name !~* '\d+([.,]\d+)?\s*(kg|kilos?|kilogrammi?)\M'
  AND name !~* '\d+([.,]\d+)?\s*(grs?|g)\M';

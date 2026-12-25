import { useEffect, useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card } from '@/components/ui/card';
import { AlertCircle, Check, Edit2, Building2 } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import type { Supplier } from '@/types';
import { useLanguage } from '@/lib/i18n';
import { buildOwnBusinessIdentity } from '@/lib/ownBusinessIdentity';
import {
  namesMatchForConfirm,
  resolveOcrSupplier,
  wouldCreateOwnBusinessSupplier,
  type OcrSupplierHints,
} from '@/lib/ocrSupplierResolution';
import { getSettings } from '@/lib/storage';

interface SupplierConfirmationDialogProps {
  isOpen: boolean;
  detectedSupplierName: string;
  existingSuppliers: Supplier[];
  ocrHints?: OcrSupplierHints;
  storeName?: string;
  onConfirm: (supplierId: string, supplierName: string, isNewSupplier: boolean) => void;
  onCancel: () => void;
}

export function SupplierConfirmationDialog({
  isOpen,
  detectedSupplierName,
  existingSuppliers,
  ocrHints,
  storeName,
  onConfirm,
  onCancel,
}: SupplierConfirmationDialogProps) {
  const { t } = useLanguage();
  const [mode, setMode] = useState<'confirm' | 'edit'>('confirm');
  const [editedName, setEditedName] = useState(detectedSupplierName);
  const [resolvedStoreName, setResolvedStoreName] = useState(storeName || '');
  const [ownBusinessError, setOwnBusinessError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setMode('confirm');
    setEditedName(detectedSupplierName);
    setOwnBusinessError('');
    if (storeName) {
      setResolvedStoreName(storeName);
      return;
    }
    getSettings()
      .then((settings) => setResolvedStoreName(settings.storeName || ''))
      .catch(() => setResolvedStoreName(''));
  }, [isOpen, detectedSupplierName, storeName]);

  const identity = useMemo(
    () => buildOwnBusinessIdentity(resolvedStoreName),
    [resolvedStoreName]
  );

  const resolution = useMemo(
    () =>
      resolveOcrSupplier(
        {
          name: detectedSupplierName,
          phone: ocrHints?.phone,
          mobile: ocrHints?.mobile,
          email: ocrHints?.email,
          vat_number: ocrHints?.vat_number,
          candidates: ocrHints?.candidates,
          rawTextHint: ocrHints?.rawTextHint,
        },
        existingSuppliers,
        identity
      ),
    [detectedSupplierName, existingSuppliers, identity, ocrHints]
  );

  const matchedSupplier = resolution.matchedSupplier;
  const suggestedSupplier = resolution.suggestedSupplier;
  const flaggedAsOwnBusiness = resolution.flaggedAsOwnBusiness;
  const isNewSupplier = !matchedSupplier && !flaggedAsOwnBusiness;

  const confirmExisting = (supplier: Supplier) => {
    onConfirm(supplier.id, supplier.name, false);
  };

  const confirmName = (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;

    if (wouldCreateOwnBusinessSupplier(trimmed, identity)) {
      setOwnBusinessError(t('supplierConfirm.cannotSaveOwnBusiness'));
      return;
    }

    const matchedByName = existingSuppliers.find((supplier) =>
      namesMatchForConfirm(supplier.name, trimmed)
    );
    if (matchedByName) {
      onConfirm(matchedByName.id, matchedByName.name, false);
      return;
    }

    onConfirm('', trimmed, true);
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onCancel()}>
      <DialogContent className="w-[calc(100%-1.5rem)] max-w-lg max-h-[90vh] overflow-y-auto overflow-x-hidden p-4 sm:p-6 [&>button]:min-h-[44px] [&>button]:min-w-[44px] [&>button]:flex [&>button]:items-center [&>button]:justify-center">
        <DialogHeader>
          <DialogTitle className="text-lg sm:text-2xl flex items-center gap-2 pr-6">
            <Building2 className="h-5 w-5 sm:h-6 sm:w-6 text-indigo-600 flex-shrink-0" />
            <span className="break-words">{t('supplierConfirm.title')}</span>
          </DialogTitle>
          <DialogDescription className="text-sm">
            {t('supplierConfirm.description')}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 mt-2">
          <Card className="p-4 bg-gradient-to-br from-indigo-50 to-purple-50 border-2 border-indigo-200">
            <Label className="text-xs text-slate-600 mb-1">{t('supplierConfirm.detectedLabel')}</Label>
            <p className="text-lg sm:text-xl font-bold text-slate-800 mt-1 break-words">{detectedSupplierName}</p>

            {flaggedAsOwnBusiness && (
              <Alert className="mt-3 bg-red-50 border-red-200">
                <AlertCircle className="h-4 w-4 text-red-600" />
                <AlertDescription className="text-sm text-red-700">
                  {t('supplierConfirm.ownBusinessWarning')}
                </AlertDescription>
              </Alert>
            )}

            {matchedSupplier && !flaggedAsOwnBusiness && (
              <Alert className="mt-3 bg-green-50 border-green-200">
                <Check className="h-4 w-4 text-green-600" />
                <AlertDescription className="text-sm text-green-700">
                  {t('supplierConfirm.existingMatch', { name: matchedSupplier.name })}
                </AlertDescription>
              </Alert>
            )}

            {isNewSupplier && (
              <Alert className="mt-3 bg-yellow-50 border-yellow-200">
                <AlertCircle className="h-4 w-4 text-yellow-600" />
                <AlertDescription className="text-sm text-yellow-700">
                  {t('supplierConfirm.newSupplierWarning')}
                </AlertDescription>
              </Alert>
            )}
          </Card>

          {ownBusinessError && (
            <Alert className="bg-red-50 border-red-200">
              <AlertCircle className="h-4 w-4 text-red-600" />
              <AlertDescription className="text-sm text-red-700">{ownBusinessError}</AlertDescription>
            </Alert>
          )}

          {mode === 'confirm' && (
            <div className="space-y-3">
              {suggestedSupplier && (
                <Button
                  onClick={() => confirmExisting(suggestedSupplier)}
                  className="w-full min-h-[44px] h-12 bg-gradient-to-r from-green-600 to-emerald-600 hover:from-green-700 hover:to-emerald-700 text-base whitespace-normal"
                >
                  <Check className="h-5 w-5 mr-2 flex-shrink-0" />
                  {t('supplierConfirm.useSuggested', { name: suggestedSupplier.name })}
                </Button>
              )}

              {!flaggedAsOwnBusiness && !matchedSupplier && (
                <Button
                  onClick={() => confirmName(detectedSupplierName)}
                  className="w-full min-h-[44px] h-12 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-base whitespace-normal"
                >
                  <Check className="h-5 w-5 mr-2 flex-shrink-0" />
                  {t('supplierConfirm.createNew')}
                </Button>
              )}

              {existingSuppliers.length > 0 && (
                <div className="space-y-2">
                  <Label className="text-sm font-semibold">{t('supplierConfirm.pickExisting')}</Label>
                  <div className="max-h-48 overflow-y-auto space-y-2 pr-1">
                    {existingSuppliers
                      .slice()
                      .sort((a, b) => a.name.localeCompare(b.name))
                      .map((supplier) => (
                        <Button
                          key={supplier.id}
                          type="button"
                          variant={suggestedSupplier?.id === supplier.id ? 'default' : 'outline'}
                          onClick={() => confirmExisting(supplier)}
                          className="w-full min-h-[44px] h-auto py-3 justify-start text-left whitespace-normal"
                        >
                          <Building2 className="h-4 w-4 mr-2 flex-shrink-0" />
                          <span className="break-words">{supplier.name}</span>
                        </Button>
                      ))}
                  </div>
                </div>
              )}

              <Button
                onClick={() => setMode('edit')}
                variant="outline"
                className="w-full min-h-[44px] h-12 border-2 border-indigo-200 hover:bg-indigo-50"
              >
                <Edit2 className="h-4 w-4 mr-2" />
                {t('supplierConfirm.editName')}
              </Button>

              <Button onClick={onCancel} variant="ghost" className="w-full min-h-[44px]">
                {t('supplierConfirm.cancel')}
              </Button>
            </div>
          )}

          {mode === 'edit' && (
            <div className="space-y-4">
              <div>
                <Label className="text-sm font-semibold mb-2">{t('supplierConfirm.editName')}</Label>
                <Input
                  value={editedName}
                  onChange={(e) => {
                    setEditedName(e.target.value);
                    setOwnBusinessError('');
                  }}
                  placeholder={t('supplierConfirm.editPlaceholder')}
                  className="h-12 min-h-[44px] text-base mt-2"
                  autoFocus
                />
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <Button
                  onClick={() => confirmName(editedName)}
                  disabled={!editedName.trim()}
                  className="flex-1 min-h-[44px] h-12 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700"
                >
                  <Check className="h-4 w-4 mr-2" />
                  {t('supplierConfirm.confirmEdit')}
                </Button>
                <Button
                  onClick={() => {
                    setMode('confirm');
                    setEditedName(detectedSupplierName);
                    setOwnBusinessError('');
                  }}
                  variant="outline"
                  className="min-h-[44px] h-12"
                >
                  {t('supplierConfirm.cancel')}
                </Button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

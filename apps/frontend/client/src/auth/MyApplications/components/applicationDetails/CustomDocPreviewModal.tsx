import React from 'react';
import { EditedImageResult } from '@edge/ui';
import { DocumentPreviewModal, DocumentPreviewFile } from '../../../../shared/components/DocumentPreviewModal';

interface CustomDocPreviewModalProps {
  previewCustomDoc: DocumentPreviewFile | null;
  onClose: () => void;
  onDownload?: (file: DocumentPreviewFile | string) => void;
  allowEditImage?: boolean;
  onSaveEditedImage?: (result: EditedImageResult) => void;
}

export function CustomDocPreviewModal({
  previewCustomDoc,
  onClose,
  onDownload,
  allowEditImage = false,
  onSaveEditedImage,
}: CustomDocPreviewModalProps) {
  return (
    <DocumentPreviewModal
      visible={previewCustomDoc !== null}
      onClose={onClose}
      file={previewCustomDoc}
      label={previewCustomDoc?.category || previewCustomDoc?.name}
      onDownload={onDownload}
      allowEditImage={allowEditImage && onSaveEditedImage !== undefined}
      onSaveEditedImage={onSaveEditedImage}
      isIdPhoto={previewCustomDoc?.isIdPhoto}
    />
  );
}

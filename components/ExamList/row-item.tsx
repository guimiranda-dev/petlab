import { generatePdf } from '@/services/generatePdf';
import { ExamUploadStatus } from '@/types/exam-upload-status';
import { ExamListItem } from '@/types/exam';
import { ExamType } from '@/types/exam_types';
import { Spinner } from '@heroui/spinner';
import { addToast } from '@heroui/toast';
import { Tooltip } from '@heroui/tooltip';
import { DateTime } from 'luxon';
import { useRouter } from 'next/navigation';
import { Key } from 'react';
import { AiFillDelete, AiFillEdit, AiFillFilePdf } from 'react-icons/ai';
import { MdCheck, MdError } from 'react-icons/md';
import { UploadExamButton } from './upload-exam-button';

interface Props {
  exam: ExamListItem;
  uploadStatus?: ExamUploadStatus;
  uploadStatusLoading?: boolean;
  uploadStatusError?: boolean;
  columnKey: Key;
  handleDelete: (examId: string) => void;
  isPendingDelete?: boolean;
}

export function RowItem({ exam, columnKey, handleDelete, isPendingDelete, uploadStatus, uploadStatusLoading, uploadStatusError }: Props) {
  const router = useRouter();
  const handleGeneratePdf = async () => {
    try {
      await generatePdf(exam.id);

      addToast({
        icon: <MdCheck className='text-white' />,
        description: 'PDF gerado com sucesso!',
        color: 'success',
      });
    } catch (error) {
      addToast({
        icon: <MdError className='text-white' />,
        description: 'Erro ao gerar o PDF!',
        color: 'danger',
      });
    }
  };

  const handleEdit = (id: string) => {
    router.push(`/exam-form?id=${id}`);
  };

  switch (columnKey) {
    case 'upload_status': {
      const labels = { processando: 'Em processamento', enviando: 'Em processamento', concluido: 'Enviado', falha: 'Falha no envio', incerto: 'A verificar' };
      return <span className={`text-sm ${!uploadStatusError && uploadStatus === 'concluido' ? 'text-success-600' : 'text-default-500'}`}>
        {uploadStatusError ? 'Status indisponível' : uploadStatusLoading ? 'Consultando…' : uploadStatus ? labels[uploadStatus] : 'Sem registro de envio'}
      </span>;
    }
    case 'exam_type':
      return (
        <div className='flex items-center justify-start gap-2'>
          <p className='text-bold text-sm capitalize'>{ExamType[exam.exam_type]}</p>
        </div>
      );
    case 'date':
      return (
        <p className='text-bold text-sm capitalize text-center'>
          {DateTime.fromISO(exam.date).toFormat('dd/MM/yyyy')}
        </p>
      );
    case 'specie':
      return (
        <p className='text-bold text-sm capitalize'>
          {exam.pet.specie}/{exam.pet.breed}
        </p>
      );
    case 'pet_name':
      return <p className='text-bold text-sm capitalize'>{exam.pet.name}</p>;
    case 'owner':
      return <p className='text-bold text-sm capitalize'>{exam.pet.owner.name}</p>;
    case 'vet':
      return <p className='text-bold text-sm capitalize'>{exam.vet.name}</p>;

    default:
      return (
        <div className='relative flex items-center justify-center gap-6'>
          <UploadExamButton exam={exam} />
          <Tooltip content='Gerar PDF'>
            <button
              className='text-lg text-default-400 cursor-pointer active:opacity-50'
              type='button'
              onClick={handleGeneratePdf}
            >
              <AiFillFilePdf />
            </button>
          </Tooltip>
          <Tooltip content='Editar exame'>
            <button
              className='text-lg text-default-400 cursor-pointer active:opacity-50'
              onClick={() => handleEdit(exam.id)}
            >
              <AiFillEdit />
            </button>
          </Tooltip>
          {isPendingDelete ? (
            <Spinner size='sm' />
          ) : (
            <Tooltip color='danger' content='Excluir exame'>
              <button
                className='text-lg text-danger cursor-pointer active:opacity-50'
                onClick={() => handleDelete(exam.id)}
              >
                <AiFillDelete />
              </button>
            </Tooltip>
          )}
        </div>
      );
  }
}

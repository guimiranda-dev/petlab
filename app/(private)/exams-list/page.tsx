'use client';

import { useEffect, useState } from 'react';
import { Header } from '@/components/header';
import { Button } from '@heroui/button';
import { SearchExam } from '@/components/ExamList/search';
import { useRouter } from 'next/navigation';
import { ExamsRequest, useExamsQueryHook } from '@/hooks/useExamsQuery.hook';
import { ExamTableData } from '@/components/ExamList/TableData';
import { Spinner } from '@heroui/spinner';

export default function Page() {
  const [totalPages, setTotalPages] = useState(1);
  const [isUpdatingClients, setIsUpdatingClients] = useState(false);
  const [updateError, setUpdateError] = useState('');
  const router = useRouter();
  const [searchProps, setSearchProps] = useState<ExamsRequest>({
    currentPage: 1,
    limit: 20,
    type: null,
    endDate: null,
    startDate: null,
    owner: undefined,
    pet: undefined,
  });

  const { data, isFetching } = useExamsQueryHook(searchProps);

  useEffect(() => {
    if (data?.count) {
      setTotalPages(Math.ceil(data.count / searchProps.limit));
    }
  }, [data?.count]);

  async function updateClients() {
    setIsUpdatingClients(true);
    setUpdateError('');
    try {
      const response = await fetch('/api/clients/sync', { method: 'POST' });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error || 'Não foi possível atualizar os clientes.');
      }
      window.location.reload();
    } catch (error) {
      setUpdateError(error instanceof Error ? error.message : 'Não foi possível atualizar os clientes.');
      setIsUpdatingClients(false);
    }
  }

  return (
    <>
      <Header />
      <section className='container mx-auto max-w-7xl p-6 bg-white my-4 rounded-md overflow-auto min-h-[calc(100vh-150px)] h-[calc(100vh-150px)]'>
        <div className='flex items-center justify-between my-4'>
          <h1 className='text-3xl text-slate-800 mb-0 font-bold'>Exames</h1>
          <div className='flex gap-2'>
            <Button variant='bordered' onPress={updateClients} isDisabled={isUpdatingClients}>
              Atualizar clientes
            </Button>
            <Button color='primary' onPress={() => router.push('/exam-form')} isDisabled={isUpdatingClients}>
              Criar novo exame
            </Button>
          </div>
        </div>
        {updateError && <p role='alert' className='text-danger mb-4'>{updateError}</p>}
        <SearchExam
          onSearch={(v) => setSearchProps({ ...searchProps, ...v })}
          searchValues={searchProps}
        />
        {data && !isFetching && (
          <ExamTableData
            data={data.data}
            page={searchProps.currentPage}
            setPage={(page) => setSearchProps({ ...searchProps, currentPage: page })}
            totalPages={totalPages}
          />
        )}

        {isFetching && (
          <div className='flex justify-center items-center'>
            <Spinner />
          </div>
        )}
      </section>
      {isUpdatingClients && (
        <div className='fixed inset-0 z-50 flex items-center justify-center bg-black/50' role='status' aria-live='polite'>
          <div className='flex flex-col items-center gap-3 rounded-md bg-white p-8'>
            <Spinner />
            <span>Atualizando clientes. Aguarde...</span>
          </div>
        </div>
      )}
    </>
  );
}

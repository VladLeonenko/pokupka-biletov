import { useAdminConfirm } from '@/components/focus/Confirm';
import { SectionHeading } from '@/components/focus/Section';
import { useEffect, useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  IconButton,
  InputAdornment,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import CloudUploadIcon from '@mui/icons-material/CloudUpload';
import SearchIcon from '@mui/icons-material/Search';
import ClearIcon from '@mui/icons-material/Clear';
import { useNavigate } from 'react-router-dom';
import {
  batchFetchPosters,
  batchFetchPostersWeb,
  batchPostersFromCacheImages,
  deleteGetbiletEvent,
  listGetbiletEvents,
  syncGetbiletCatalog,
  updateGetbiletEvent,
  uploadAdminImage,
  type GetbiletEventRow,
} from '@/services/getbiletAdminApi';
import { useToast } from '@/components/common/ToastProvider';

function isAbsentFromLastCatalog(r: GetbiletEventRow): boolean {
  const sync = r.catalog_last_sync_at;
  if (!sync) return false;
  const seen = r.last_seen_in_catalog_at;
  if (!seen) return true;
  return new Date(seen).getTime() < new Date(sync).getTime();
}

export function GetbiletEventsListPage() {
  const ask = useAdminConfirm();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [publishedFilter, setPublishedFilter] = useState<'all' | '1' | '0'>('all');
  const [archiveFilter, setArchiveFilter] = useState<'all' | 'active' | 'archive'>('active');
  const [bannerRowId, setBannerRowId] = useState<number | null>(null);
  const bannerFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(searchInput.trim()), 280);
    return () => clearTimeout(t);
  }, [searchInput]);

  const { data: rows = [], isLoading, isFetching, isError, error, refetch } = useQuery({
    queryKey: [
      'getbilet-events',
      debouncedQ,
      publishedFilter,
      archiveFilter,
    ] as const,
    queryFn: () =>
      listGetbiletEvents({
        q: debouncedQ || undefined,
        published: publishedFilter === 'all' ? undefined : publishedFilter,
        archived: archiveFilter === 'all' ? undefined : archiveFilter,
      }),
  });

  const del = useMutation({
    mutationFn: deleteGetbiletEvent,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['getbilet-events'] });
      showToast('Удалено', 'success');
    },
    onError: (e: Error) => showToast(e.message, 'error'),
  });

  const syncCatalog = useMutation({
    mutationFn: syncGetbiletCatalog,
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['getbilet-events'] });
      showToast(`Каталог синхронизирован: ${data.count} позиций`, 'success');
    },
    onError: (e: Error) => showToast(e.message, 'error'),
  });

  const batchPosters = useMutation({
    mutationFn: () =>
      batchFetchPosters({ limit: 40, also_banner: true, delay_ms: 450, force: false }),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['getbilet-events'] });
      if (data.hint) {
        showToast(data.hint, 'warning');
        return;
      }
      const ok = data.results.filter((x) => x.ok).length;
      const fail = data.results.length - ok;
      showToast(`Готово: ${ok} ок, ${fail} ошибок из ${data.results.length}`, fail ? 'warning' : 'success');
    },
    onError: (e: Error) => showToast(e.message, 'error'),
  });

  const batchWebPosters = useMutation({
    mutationFn: () => batchFetchPostersWeb({ limit: 25, force: false, delay_ms: 700 }),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['getbilet-events'] });
      if (data.hint) {
        showToast(data.hint, 'warning');
        return;
      }
      const ok = data.results.filter((x) => x.ok).length;
      const fail = data.results.length - ok;
      showToast(`Поиск Google: ${ok} ок, ${fail} без картинки`, fail ? 'warning' : 'success');
    },
    onError: (e: Error) => showToast(e.message, 'error'),
  });

  const uploadBanner = useMutation({
    mutationFn: async ({ id, file }: { id: number; file: File }) => {
      const { url } = await uploadAdminImage(file);
      return updateGetbiletEvent(id, { banner_url_manual: url });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['getbilet-events'] });
      showToast('Баннер сохранён', 'success');
    },
    onError: (e: Error) => showToast(e.message, 'error'),
  });

  const postersFromCache = useMutation({
    mutationFn: batchPostersFromCacheImages,
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['getbilet-events'] });
      showToast(
        data.hint ?? `Обложки из API кэша: обновлено ${data.updated}`,
        data.hint ? 'warning' : 'success',
      );
    },
    onError: (e: Error) => showToast(e.message, 'error'),
  });

  if (isLoading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', p: 4 }}>
        <CircularProgress />
      </Box>
    );
  }

  const listBusy = isFetching;

  if (isError) {
    return (
      <Box sx={{ p: 2 }}>
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => refetch()}>
          {(error as Error)?.message || 'Не удалось загрузить список'}
        </Alert>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          Проверьте: роль admin или sales_manager; в backend/.env —{' '}
          <code>GETBILET_USE_MAIN_DATABASE=1</code> и миграции GetBilet в той же БД, что CRM; или отдельные TICKET_PG*.
        </Typography>
        <Button onClick={() => refetch()}>Повторить</Button>
      </Box>
    );
  }

  return (
    <Box>
      <SectionHeading icon="ticket" title="Мероприятия" detail={`GetBilet · В выборке ${rows.length}`}>
        <Button variant="contained" onClick={() => navigate('/admin/getbilet/events/new')}>
          Добавить карточку
        </Button>
      </SectionHeading>

      <details className="bvHelp">
        <summary>Синхронизация каталога и массовое обновление</summary>
        <div className="bvActions">
        <Button
          variant="outlined"
          color="primary"
          disabled={syncCatalog.isPending}
          onClick={async () => {
            if (!await ask('Скачать каталог из GetBilet API в БД и создать карточки для новых спектаклей?', 'Синхронизировать', false)) return;
            syncCatalog.mutate();
          }}
        >
          Синхронизировать каталог
        </Button>
        <Button
          variant="outlined"
          color="secondary"
          disabled={postersFromCache.isPending}
          onClick={async () => {
            if (!await ask('Заполнить постеры из ImageUrl в кэше каталога (нужна сначала синхронизация)?', 'Заполнить', false)) return;
            postersFromCache.mutate();
          }}
        >
          Постеры из кэша API
        </Button>
        <Button
          variant="outlined"
          disabled={batchPosters.isPending}
          onClick={async () => {
            if (
              !await ask('Подтянуть постеры со страниц театров для всех карточек, где задан URL страницы и ещё нет постера?', 'Подтянуть', false)
            ) {
              return;
            }
            batchPosters.mutate();
          }}
        >
          Массово: постеры со страниц
        </Button>
        <Button
          variant="outlined"
          color="info"
          disabled={batchWebPosters.isPending}
          onClick={async () => {
            if (
              !await ask('Найти обложки в Google по названию (нужны ключи в .env)? Заполняется поле «из поиска», не ручной постер.', 'Найти', false)
            ) {
              return;
            }
            batchWebPosters.mutate();
          }}
        >
          Массово: Google (картинки)
        </Button>
        </div>
      </details>
      <Box className="bvTools"
        sx={{
          display: 'flex',
          flexWrap: 'wrap',
          gap: 2,
          mb: 2,
          alignItems: 'center',
        }}
      >
        <TextField
          size="small"
          placeholder="Поиск: id GetBilet, название, заметки, название из каталога…"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          autoComplete="off"
          sx={{ flex: '1 1 280px', minWidth: 0 }}
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <SearchIcon color="action" fontSize="small" />
              </InputAdornment>
            ),
            endAdornment: searchInput ? (
              <InputAdornment position="end">
                <IconButton
                  size="small"
                  aria-label="Очистить"
                  onClick={() => {
                    setSearchInput('');
                    setDebouncedQ('');
                  }}
                >
                  <ClearIcon fontSize="small" />
                </IconButton>
              </InputAdornment>
            ) : null,
          }}
        />
        <ToggleButtonGroup
          size="small"
          exclusive
          value={publishedFilter}
          onChange={(_, v) => v != null && setPublishedFilter(v)}
        >
          <ToggleButton value="all">Все</ToggleButton>
          <ToggleButton value="1">В продаже</ToggleButton>
          <ToggleButton value="0">Скрытые</ToggleButton>
        </ToggleButtonGroup>
        <ToggleButtonGroup
          size="small"
          exclusive
          value={archiveFilter}
          onChange={(_, v) => v != null && setArchiveFilter(v)}
        >
          <ToggleButton value="active">Актуальные</ToggleButton>
          <ToggleButton value="archive">Архив</ToggleButton>
          <ToggleButton value="all">Все даты</ToggleButton>
        </ToggleButtonGroup>
        {listBusy && <CircularProgress size={22} sx={{ flexShrink: 0 }} />}
      </Box>

      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        {rows.length === 0 && !debouncedQ && publishedFilter === 'all' ? (
          <>
            Список пустой, пока вы не загрузите каталог из GetBilet или не создадите карточку вручную. После
            появления строк укажите «Страницу спектакля» в карточке и подтяните постер.
          </>
        ) : rows.length === 0 ? (
          <>По запросу ничего не найдено — измените поиск или сбросьте фильтр «статус».</>
        ) : (
          <>
            Показано {rows.length}{debouncedQ || publishedFilter !== 'all' || archiveFilter !== 'active' ? ' (с фильтром)' : ''}. Каталог в БД не
            затирается при исчезновении спектакля из GetBilet. Метка «не в последнем каталоге» — id не было в ответе при
            последней синхронизации.
          </>
        )}
      </Typography>
      {rows.length === 0 && (
        <Alert severity="info" sx={{ mb: 2 }}>
          <Typography variant="body2" sx={{ mb: 1.5 }}>
            <strong>Шаг 1.</strong> Нажмите «Синхронизировать каталог» — бэкенд запросит репертуар у GetBilet и
            создаст строки в этой таблице (и кэш в БД). Нужны рабочие ключи в <code>backend/.env</code>{' '}
            (<code>GETBILET_USER_ID</code>, <code>GETBILET_HASH</code>, протокол <code>auto</code> или{' '}
            <code>rest_v2</code>).
          </Typography>
          <Typography variant="body2" sx={{ mb: 1.5 }}>
            <strong>Шаг 2 (опционально).</strong> «Добавить карточку» — если нужно вручную привязать один id
            репертуара.
          </Typography>
          <Button
            variant="contained"
            size="medium"
            disabled={syncCatalog.isPending}
            onClick={async () => {
              if (!await ask('Скачать каталог из GetBilet API в БД и создать карточки для новых спектаклей?', 'Синхронизировать', false)) {
                return;
              }
              syncCatalog.mutate();
            }}
          >
            Синхронизировать каталог сейчас
          </Button>
        </Alert>
      )}
      <input
        ref={bannerFileRef}
        type="file"
        accept="image/jpeg,image/png,image/gif,image/webp,image/svg+xml"
        hidden
        onChange={async (e) => {
          const id = bannerRowId;
          const f = e.target.files?.[0];
          e.target.value = '';
          setBannerRowId(null);
          if (!id || !f) return;
          uploadBanner.mutate({ id, file: f });
        }}
      />
      <Paper variant="outlined">
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell sx={{ width: 72 }}> </TableCell>
              <TableCell sx={{ width: 120 }}>Баннер</TableCell>
              <TableCell>Внешний id</TableCell>
              <TableCell>Название (ручное)</TableCell>
              <TableCell>Порядок</TableCell>
              <TableCell>Статус</TableCell>
              <TableCell>Каталог</TableCell>
              <TableCell align="right">Действия</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8}>
                  <Typography color="text.secondary" sx={{ py: 2 }}>
                    {debouncedQ || publishedFilter !== 'all'
                      ? 'Нет строк, подходящих под поиск. Очистите поле поиска или переключите «Все».'
                      : 'Пока нет строк — выполните синхронизацию выше или добавьте карточку вручную.'}
                  </Typography>
                </TableCell>
              </TableRow>
            ) : (
              rows.map((r) => (
                <TableRow key={r.id} hover>
                  <TableCell>
                    {(r.poster_url_manual || r.poster_url_web) ? (
                      <Box
                        component="img"
                        src={(r.poster_url_manual || r.poster_url_web) as string}
                        alt=""
                        sx={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 1 }}
                      />
                    ) : (
                      <Typography variant="caption" color="text.secondary">
                        —
                      </Typography>
                    )}
                  </TableCell>
                  <TableCell>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexWrap: 'wrap' }}>
                      {r.banner_url_manual ? (
                        <Box
                          component="img"
                          src={r.banner_url_manual}
                          alt=""
                          sx={{
                            width: 72,
                            height: 40,
                            objectFit: 'cover',
                            borderRadius: 0.5,
                            border: '1px solid',
                            borderColor: 'divider',
                          }}
                        />
                      ) : (
                        <Typography variant="caption" color="text.secondary">
                          —
                        </Typography>
                      )}
                      <Tooltip title="Загрузить баннер (hero)">
                        <span>
                          <IconButton
                            size="small"
                            disabled={uploadBanner.isPending}
                            onClick={() => {
                              setBannerRowId(r.id);
                              queueMicrotask(() => bannerFileRef.current?.click());
                            }}
                            aria-label="Загрузить баннер"
                          >
                            <CloudUploadIcon fontSize="small" />
                          </IconButton>
                        </span>
                      </Tooltip>
                    </Box>
                  </TableCell>
                  <TableCell sx={{ fontFamily: 'monospace' }}>{r.getbilet_external_id}</TableCell>
                  <TableCell>{r.title_manual || '—'}</TableCell>
                  <TableCell>{r.sort_order}</TableCell>
                  <TableCell>
                    {r.is_archived ? (
                      <Chip size="small" label="Архив" color="warning" variant="outlined" sx={{ mr: 0.5 }} />
                    ) : null}
                    {r.is_published ? (
                      <Chip size="small" label="В продаже" color="success" variant="outlined" />
                    ) : (
                      <Chip size="small" label="Скрыто" />
                    )}
                  </TableCell>
                  <TableCell>
                    {isAbsentFromLastCatalog(r) ? (
                      <Tooltip title="В последнем ответе GetBilet при синхронизации этого id не было — данные в БД сохранены">
                        <Chip size="small" label="Нет в последнем каталоге" color="warning" variant="outlined" />
                      </Tooltip>
                    ) : r.catalog_last_sync_at ? (
                      <Chip size="small" label="В каталоге" variant="outlined" />
                    ) : (
                      <Typography variant="caption" color="text.secondary">
                        —
                      </Typography>
                    )}
                  </TableCell>
                  <TableCell align="right">
                    <Tooltip title="Редактировать">
                      <IconButton size="small" onClick={() => navigate(`/admin/getbilet/events/${r.id}`)}>
                        <EditIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                    <Tooltip title="Удалить">
                      <IconButton
                        size="small"
                        onClick={async () => {
                          if (await ask(`Удалить карточку ${r.getbilet_external_id}?`, 'Удалить')) del.mutate(r.id);
                        }}
                      >
                        <DeleteIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </Paper>
    </Box>
  );
}

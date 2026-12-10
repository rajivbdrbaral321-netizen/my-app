import { Image } from 'expo-image';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  type FlatListProps,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { useTheme } from '@/hooks/use-theme';
import {
  ARTWORK_PAGE_SIZE,
  fetchArtworkDetail,
  fetchArtworks,
  type Artwork,
  type ArtworkDetail,
} from '@/services/cleveland-art-api';

const ARTWORK_VIEWABILITY_CONFIG: NonNullable<FlatListProps<Artwork>['viewabilityConfig']> = {
  itemVisiblePercentThreshold: 25,
};

function formatDimensions(dimensions: ArtworkDetail['dimensions']): string | undefined {
  if (typeof dimensions === 'string') {
    return dimensions;
  }
  if (!dimensions) {
    return undefined;
  }

  const formatted = Object.entries(dimensions).flatMap(([label, values]) => {
    if (!values) {
      return [];
    }

    const metric = [values.height, values.width, values.depth]
      .filter((value): value is number => typeof value === 'number')
      .map((value) => (value * 100).toLocaleString(undefined, { maximumFractionDigits: 1 }))
      .join(' × ');
    const imperial = [values.height_inch, values.width_inch, values.depth_inch]
      .filter((value): value is number => typeof value === 'number')
      .map((value) => value.toLocaleString(undefined, { maximumFractionDigits: 1 }))
      .join(' × ');
    const measurements = [
      metric ? `${metric} cm` : null,
      imperial ? `${imperial} in.` : null,
    ].filter((value): value is string => value !== null);

    return measurements.length
      ? [`${label.charAt(0).toUpperCase()}${label.slice(1)}: ${measurements.join(' / ')}`]
      : [];
  });

  return formatted.length ? formatted.join('\n') : undefined;
}

export default function HomeScreen() {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const numColumns = width < 560 ? 2 : width < 900 ? 3 : 4;
  const [artworks, setArtworks] = useState<Artwork[]>([]);
  const [visibleImageIds, setVisibleImageIds] = useState<Set<number>>(() => new Set());
  const [query, setQuery] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [selectedArtwork, setSelectedArtwork] = useState<ArtworkDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const detailRequestRef = useRef<AbortController | null>(null);
  const pageRequestRef = useRef<AbortController | null>(null);
  const onViewableItemsChanged = useCallback<
    NonNullable<FlatListProps<Artwork>['onViewableItemsChanged']>
  >(({ viewableItems }) => {
    setVisibleImageIds(new Set(viewableItems.map(({ item }) => item.id)));
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    fetchArtworks(submittedQuery, { signal: controller.signal })
      .then((firstPage) => {
        setArtworks(firstPage);
        setVisibleImageIds(new Set());
        setHasMore(firstPage.length === ARTWORK_PAGE_SIZE);
        setPageError(null);
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) {
          return;
        }
        setError(cause instanceof Error ? cause.message : 'Something went wrong. Please try again.');
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoading(false);
          setRefreshing(false);
        }
      });

    return () => controller.abort();
  }, [submittedQuery, reloadKey]);

  useEffect(
    () => () => {
      detailRequestRef.current?.abort();
      pageRequestRef.current?.abort();
    },
    [],
  );

  const abortPageRequest = useCallback(() => {
    pageRequestRef.current?.abort();
    pageRequestRef.current = null;
    setLoadingMore(false);
  }, []);

  const refresh = useCallback(() => {
    abortPageRequest();
    setError(null);
    setPageError(null);
    setLoading(true);
    setRefreshing(true);
    setReloadKey((key) => key + 1);
  }, [abortPageRequest]);

  const submitSearch = useCallback(() => {
    abortPageRequest();
    setError(null);
    setPageError(null);
    setLoading(true);
    setArtworks([]);
    setVisibleImageIds(new Set());
    setHasMore(true);
    setSubmittedQuery(query.trim());
    setReloadKey((key) => key + 1);
  }, [abortPageRequest, query]);

  const loadMore = useCallback(
    async (retry = false) => {
      if (loading || loadingMore || !hasMore || pageRequestRef.current || (pageError && !retry)) {
        return;
      }

      const controller = new AbortController();
      pageRequestRef.current = controller;
      setLoadingMore(true);
      setPageError(null);

      try {
        const nextPage = await fetchArtworks(submittedQuery, {
          skip: artworks.length,
          signal: controller.signal,
        });
        if (controller.signal.aborted) {
          return;
        }

        const existingIds = new Set(artworks.map(({ id }) => id));
        const newArtworks = nextPage.filter(({ id }) => !existingIds.has(id));
        if (newArtworks.length === 0) {
          setHasMore(false);
        } else {
          setArtworks((current) => {
            const currentIds = new Set(current.map(({ id }) => id));
            return [...current, ...newArtworks.filter(({ id }) => !currentIds.has(id))];
          });
          setHasMore(nextPage.length === ARTWORK_PAGE_SIZE);
        }
      } catch (cause: unknown) {
        if (!controller.signal.aborted) {
          setPageError(
            cause instanceof Error ? cause.message : 'Could not load more artworks. Please retry.',
          );
        }
      } finally {
        if (pageRequestRef.current === controller) {
          pageRequestRef.current = null;
        }
        if (!controller.signal.aborted) {
          setLoadingMore(false);
        }
      }
    },
    [artworks, hasMore, loading, loadingMore, pageError, submittedQuery],
  );

  const openArtwork = useCallback((artwork: Artwork) => {
    detailRequestRef.current?.abort();
    const controller = new AbortController();
    detailRequestRef.current = controller;
    setSelectedArtwork(artwork);
    setDetailError(null);
    setDetailLoading(true);

    fetchArtworkDetail(artwork.id, controller.signal)
      .then((details) => {
        if (!controller.signal.aborted) {
          setSelectedArtwork({ ...artwork, ...details });
        }
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) {
          setDetailError(
            cause instanceof Error ? cause.message : 'Could not load additional artwork details.',
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setDetailLoading(false);
        }
      });
  }, []);

  const closeArtwork = useCallback(() => {
    detailRequestRef.current?.abort();
    detailRequestRef.current = null;
    setSelectedArtwork(null);
    setDetailError(null);
    setDetailLoading(false);
  }, []);

  const renderArtwork = useCallback(
    ({ item }: { item: Artwork }) => {
      const artist = item.creators?.[0]?.description ?? 'Artist not listed';
      const imageUrl = item.images?.web?.url;
      const imageIsVisible = visibleImageIds.has(item.id);

      return (
        <View style={[styles.artworkCard, { backgroundColor: theme.backgroundElement }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`View details for ${item.title || 'untitled artwork'}`}
            onPress={() => openArtwork(item)}>
            {imageUrl && imageIsVisible ? (
              <Image
                source={{ uri: imageUrl }}
                style={styles.artworkImage}
                contentFit="cover"
                cachePolicy="disk"
                accessibilityLabel={`Artwork image: ${item.title}`}
              />
            ) : (
              <View
                style={[
                  styles.imagePlaceholder,
                  { backgroundColor: theme.backgroundSelected },
                ]}>
                {!imageUrl ? (
                  <ThemedText themeColor="textSecondary">Image unavailable</ThemedText>
                ) : null}
              </View>
            )}
          </Pressable>
          <View style={styles.artworkInfo}>
            <ThemedText style={styles.artworkTitle} numberOfLines={2}>
              {item.title || 'Untitled'}
            </ThemedText>
            <ThemedText themeColor="textSecondary" style={styles.artworkArtist} numberOfLines={2}>
              {artist}
            </ThemedText>
            {item.creation_date ? (
              <ThemedText themeColor="textSecondary" style={styles.artworkDate}>
                {item.creation_date}
              </ThemedText>
            ) : null}
          </View>
        </View>
      );
    },
    [
      openArtwork,
      theme.backgroundElement,
      theme.backgroundSelected,
      visibleImageIds,
    ],
  );

  const listHeader = (
    <View style={styles.header}>
      <ThemedText themeColor="textSecondary" style={styles.eyebrow}>
        CLEVELAND MUSEUM OF ART
      </ThemedText>
      <ThemedText style={[styles.heading, { color: theme.text }]}>Pocket Gallery</ThemedText>
      <ThemedText themeColor="textSecondary" style={styles.intro}>
        Discover art from the museum’s open collection.
      </ThemedText>
      <View style={styles.searchRow}>
        <TextInput
          accessibilityLabel="Search artworks"
          placeholder="Search artworks or artists"
          placeholderTextColor={theme.textSecondary}
          value={query}
          onChangeText={setQuery}
          onSubmitEditing={submitSearch}
          returnKeyType="search"
          style={[
            styles.searchInput,
            {
              backgroundColor: theme.backgroundElement,
              borderColor: theme.textSecondary,
              color: theme.text,
            },
          ]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Submit artwork search"
          onPress={submitSearch}
          style={({ pressed }) => [
            styles.searchButton,
            { backgroundColor: theme.text, opacity: pressed ? 0.75 : 1 },
          ]}>
          <Text style={[styles.searchButtonText, { color: theme.background }]}>Search</Text>
        </Pressable>
      </View>
      <ThemedText type="smallBold" style={styles.sectionTitle}>
        {submittedQuery ? `Results for “${submittedQuery}”` : 'Featured artworks'}
      </ThemedText>
    </View>
  );

  const renderEmpty = () => {
    if (loading) {
      return (
        <View style={styles.message}>
          <ActivityIndicator size="large" color={theme.text} />
          <ThemedText themeColor="textSecondary" style={styles.messageText}>
            Loading artworks…
          </ThemedText>
        </View>
      );
    }

    if (error) {
      return (
        <View style={styles.message}>
          <ThemedText type="smallBold">Couldn’t load the collection</ThemedText>
          <ThemedText themeColor="textSecondary" style={styles.messageText}>
            {error} Check your connection and try again.
          </ThemedText>
          <Pressable
            accessibilityRole="button"
            onPress={refresh}
            style={[styles.retryButton, { backgroundColor: theme.text }]}>
            <Text style={[styles.retryText, { color: theme.background }]}>Try again</Text>
          </Pressable>
        </View>
      );
    }

    return (
      <View style={styles.message}>
        <ThemedText type="smallBold">No artworks found</ThemedText>
        <ThemedText themeColor="textSecondary" style={styles.messageText}>
          Try a different artwork or artist name.
        </ThemedText>
      </View>
    );
  };

  const detailMetadata = selectedArtwork
    ? [
        { label: 'Date', value: selectedArtwork.creation_date },
        { label: 'Medium', value: selectedArtwork.technique },
        { label: 'Department', value: selectedArtwork.department },
        { label: 'Dimensions', value: formatDimensions(selectedArtwork.dimensions) },
        { label: 'Credit', value: selectedArtwork.creditline },
        { label: 'Accession number', value: selectedArtwork.accession_number },
      ]
    : [];

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: theme.background }]}>
      <FlatList
        key={`artworks-${numColumns}`}
        style={styles.list}
        data={artworks}
        keyExtractor={(item) => String(item.id)}
        renderItem={renderArtwork}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={renderEmpty}
        ListFooterComponent={
          loadingMore ? (
            <View style={styles.listFooter}>
              <ActivityIndicator size="small" color={theme.text} />
              <ThemedText themeColor="textSecondary">Loading more artworks…</ThemedText>
            </View>
          ) : pageError ? (
            <View style={styles.listFooter}>
              <ThemedText themeColor="textSecondary">{pageError}</ThemedText>
              <Pressable
                accessibilityRole="button"
                onPress={() => loadMore(true)}
                style={[styles.retryButton, { backgroundColor: theme.text }]}>
                <Text style={[styles.retryText, { color: theme.background }]}>Retry</Text>
              </Pressable>
            </View>
          ) : !hasMore && artworks.length > 0 ? (
            <ThemedText themeColor="textSecondary" style={styles.listEnd}>
              You’re all caught up.
            </ThemedText>
          ) : undefined
        }
        contentContainerStyle={styles.listContent}
        columnWrapperStyle={styles.artworkRow}
        numColumns={numColumns}
        viewabilityConfig={ARTWORK_VIEWABILITY_CONFIG}
        onViewableItemsChanged={onViewableItemsChanged}
        onEndReached={() => loadMore()}
        onEndReachedThreshold={0.25}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={refresh}
            tintColor={theme.text}
            colors={[theme.text]}
          />
        }
        accessibilityLabel="Artwork collection"
      />
      {error && artworks.length > 0 ? (
        <View style={[styles.errorBanner, { backgroundColor: theme.backgroundElement }]}>
          <ThemedText themeColor="textSecondary" style={styles.bannerText}>
            Couldn’t refresh. Showing previously loaded artworks.
          </ThemedText>
          <Pressable accessibilityRole="button" onPress={refresh} hitSlop={8}>
            <ThemedText type="smallBold">Retry</ThemedText>
          </Pressable>
        </View>
      ) : null}
      <Modal
        visible={selectedArtwork !== null}
        animationType="slide"
        onRequestClose={closeArtwork}>
        <SafeAreaView
          style={[styles.detailModal, { backgroundColor: theme.background }]}
          accessibilityViewIsModal>
          <View style={styles.detailHeader}>
            <ThemedText type="smallBold">Artwork details</ThemedText>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close artwork details"
              onPress={closeArtwork}
              style={styles.closeButton}>
              <Text style={[styles.closeButtonText, { color: theme.text }]}>Close</Text>
            </Pressable>
          </View>
          {selectedArtwork ? (
            <ScrollView contentContainerStyle={styles.detailContent}>
              {selectedArtwork.images?.web?.url ? (
                <Image
                  source={{ uri: selectedArtwork.images.web.url }}
                  style={[styles.detailImage, { height: Math.min(width * 0.85, 480) }]}
                  contentFit="contain"
                  cachePolicy="disk"
                  accessibilityLabel={`Artwork image: ${selectedArtwork.title}`}
                />
              ) : (
                <View
                  style={[
                    styles.detailImagePlaceholder,
                    { backgroundColor: theme.backgroundElement },
                  ]}>
                  <ThemedText themeColor="textSecondary">Image unavailable</ThemedText>
                </View>
              )}
              <ThemedText style={[styles.detailTitle, { color: theme.text }]}>
                {selectedArtwork.title || 'Untitled'}
              </ThemedText>
              {selectedArtwork.creators?.[0]?.description ? (
                <ThemedText themeColor="textSecondary" style={styles.detailArtist}>
                  {selectedArtwork.creators[0].description}
                </ThemedText>
              ) : null}
              {detailLoading ? (
                <View style={styles.detailLoading}>
                  <ActivityIndicator size="small" color={theme.text} />
                  <ThemedText themeColor="textSecondary">Loading details…</ThemedText>
                </View>
              ) : null}
              {detailError ? (
                <View style={styles.detailError}>
                  <ThemedText themeColor="textSecondary">{detailError}</ThemedText>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => openArtwork(selectedArtwork)}
                    style={[styles.retryButton, { backgroundColor: theme.text }]}>
                    <Text style={[styles.retryText, { color: theme.background }]}>Try again</Text>
                  </Pressable>
                </View>
              ) : null}
              {detailMetadata.map(({ label, value }) =>
                value ? (
                  <View key={label} style={styles.detailMetadataRow}>
                    <ThemedText type="smallBold">{label}</ThemedText>
                    <ThemedText themeColor="textSecondary" style={styles.detailMetadataValue}>
                      {value}
                    </ThemedText>
                  </View>
                ) : null,
              )}
              {selectedArtwork.description || selectedArtwork.did_you_know ? (
                <View style={styles.descriptionSection}>
                  <ThemedText type="smallBold">About this artwork</ThemedText>
                  <ThemedText themeColor="textSecondary" style={styles.descriptionText}>
                    {selectedArtwork.description || selectedArtwork.did_you_know}
                  </ThemedText>
                </View>
              ) : !detailLoading && !detailError ? (
                <ThemedText themeColor="textSecondary" style={styles.descriptionText}>
                  No description is available for this artwork.
                </ThemedText>
              ) : null}
            </ScrollView>
          ) : null}
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  list: {
    flex: 1,
    width: '100%',
    maxWidth: 1120,
    alignSelf: 'center',
  },
  listContent: {
    paddingHorizontal: 16,
    paddingTop: 88,
    paddingBottom: 24,
  },
  header: {
    paddingTop: 16,
    paddingBottom: 20,
  },
  eyebrow: {
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 1,
  },
  heading: {
    fontSize: 32,
    lineHeight: 40,
    fontWeight: '700',
    marginTop: 6,
  },
  intro: {
    fontSize: 16,
    lineHeight: 24,
    marginTop: 4,
  },
  searchRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 20,
    marginBottom: 24,
  },
  searchInput: {
    flex: 1,
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    fontSize: 16,
  },
  searchButton: {
    minHeight: 48,
    minWidth: 78,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  searchButtonText: {
    fontSize: 16,
    fontWeight: '700',
  },
  sectionTitle: {
    fontSize: 20,
  },
  artworkRow: {
    gap: 12,
    marginBottom: 12,
  },
  artworkCard: {
    flex: 1,
    overflow: 'hidden',
    borderRadius: 14,
  },
  artworkImage: {
    width: '100%',
    aspectRatio: 0.88,
    backgroundColor: '#dedede',
  },
  imagePlaceholder: {
    width: '100%',
    aspectRatio: 0.88,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 8,
  },
  artworkInfo: {
    padding: 12,
    gap: 4,
  },
  artworkTitle: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '700',
  },
  artworkArtist: {
    fontSize: 14,
    lineHeight: 20,
  },
  artworkDate: {
    fontSize: 14,
    lineHeight: 20,
  },
  message: {
    alignItems: 'center',
    padding: 24,
    gap: 10,
  },
  messageText: {
    textAlign: 'center',
    fontSize: 16,
    lineHeight: 24,
  },
  retryButton: {
    minHeight: 48,
    minWidth: 120,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
    paddingHorizontal: 16,
  },
  retryText: {
    fontSize: 16,
    fontWeight: '700',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 10,
    gap: 12,
  },
  bannerText: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
  },
  listFooter: {
    minHeight: 88,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 16,
  },
  listEnd: {
    textAlign: 'center',
    paddingVertical: 24,
  },
  detailModal: {
    flex: 1,
  },
  detailHeader: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#888888',
  },
  closeButton: {
    minHeight: 48,
    minWidth: 56,
    justifyContent: 'center',
    alignItems: 'flex-end',
  },
  closeButtonText: {
    fontSize: 16,
    fontWeight: '700',
  },
  detailContent: {
    width: '100%',
    maxWidth: 800,
    alignSelf: 'center',
    padding: 20,
    paddingBottom: 40,
  },
  detailImage: {
    width: '100%',
    backgroundColor: '#171717',
    borderRadius: 12,
  },
  detailImagePlaceholder: {
    width: '100%',
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
  },
  detailTitle: {
    fontSize: 28,
    lineHeight: 36,
    fontWeight: '700',
    marginTop: 20,
  },
  detailArtist: {
    fontSize: 17,
    lineHeight: 25,
    marginTop: 6,
  },
  detailLoading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 20,
  },
  detailError: {
    gap: 12,
    marginTop: 20,
  },
  detailMetadataRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#888888',
    paddingVertical: 14,
    gap: 4,
  },
  detailMetadataValue: {
    fontSize: 16,
    lineHeight: 24,
  },
  descriptionSection: {
    marginTop: 20,
    gap: 8,
  },
  descriptionText: {
    fontSize: 16,
    lineHeight: 25,
  },
});

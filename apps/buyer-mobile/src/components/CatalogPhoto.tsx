import React, { useState } from 'react';
import { Image } from 'expo-image';

interface CatalogPhotoProps {
  uri: string;
  style: React.ComponentProps<typeof Image>['style'];
  transition?: number;
  fallback: React.ReactElement;
}

/** Remount only the photo on source changes; never retry a failed source in a
 * render loop. The caller owns the media frame and the catalog URL policy. */
export function CatalogPhoto(props: CatalogPhotoProps) {
  return <CatalogPhotoContent key={props.uri} {...props} />;
}

function CatalogPhotoContent({ uri, style, transition, fallback }: CatalogPhotoProps) {
  const [failed, setFailed] = useState(false);
  if (failed) return fallback;
  return (
    <Image
      source={{ uri }}
      style={style}
      contentFit="cover"
      transition={transition}
      accessible={false}
      onError={() => setFailed(true)}
    />
  );
}

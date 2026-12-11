import React, { useState } from 'react';
import { View, Text, Image } from 'react-native';
import { usePublicSystemConfig } from '@edge/api';
import { ClientReportTab } from './clientSoaOpPreviewTypes';
import { modalStyles } from './styles/clientSoaOpModalStyles';

interface Props {
  officeName: string;
  activeTab: ClientReportTab;
}

export function ClientSoaOpPaperHeader({ officeName, activeTab }: Props) {
  const { config } = usePublicSystemConfig();
  const [leftFailed, setLeftFailed] = useState(false);
  const [rightFailed, setRightFailed] = useState(false);

  const officeColor =
    activeTab === 'form'
      ? { color: '#1D4ED8' }
      : activeTab === 'issued'
        ? { color: '#6D28D9' }
        : activeTab === 'or'
          ? { color: '#059669' }
          : activeTab === 'op'
            ? { color: '#047857' }
            : { color: '#0284C7' };

  return (
    <View
      style={[
        modalStyles.republicHeader,
        {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
        },
      ]}
    >
      <View style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}>
        {!leftFailed && (
          <Image
            source={{ uri: config.reportLogos.leftSealUrl }}
            style={{ width: 44, height: 44 }}
            resizeMode="contain"
            onError={() => setLeftFailed(true)}
          />
        )}
      </View>
      <View style={{ flex: 1, alignItems: 'center' }}>
        <Text style={modalStyles.republicTitle}>Republic of the Philippines</Text>
        <Text style={modalStyles.agencyTitle}>NATIONAL TELECOMMUNICATIONS COMMISSION</Text>
        <Text style={[modalStyles.officeTitle, officeColor]}>{officeName}</Text>
      </View>
      <View style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}>
        {!rightFailed && (
          <Image
            source={{ uri: config.reportLogos.agencySealUrl }}
            style={{ width: 44, height: 44 }}
            resizeMode="contain"
            onError={() => setRightFailed(true)}
          />
        )}
      </View>
    </View>
  );
}

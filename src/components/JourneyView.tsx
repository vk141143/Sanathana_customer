import React from 'react';
import type { UserProfile, SadhanaTask } from '../types';
import { ProgressDashboard } from './sadhana/ProgressDashboard';

export const JourneyView: React.FC<{
  user: UserProfile;
  tasks: SadhanaTask[];
  onBack: () => void;
  period: 'daily' | 'weekly' | 'monthly';
  analytics: React.ReactNode;
}> = ({ onBack, period, analytics }) => (
  <ProgressDashboard onBack={onBack} period={period} analytics={analytics}/>
);

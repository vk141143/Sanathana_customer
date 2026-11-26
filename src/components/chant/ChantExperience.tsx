import React from 'react';
import { practiceChantCatalogue } from '../../lib/practiceChant';
import { ChantExperienceContent, type ChantExperienceProps } from './ChantExperienceContent';
import './chant.css';
const services = { practices: practiceChantCatalogue };
export function ChantExperience(props:ChantExperienceProps) { return <ChantExperienceContent {...props} services={services}/>; }

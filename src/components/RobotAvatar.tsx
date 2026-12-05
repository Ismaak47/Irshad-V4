import React from 'react';
import { motion } from 'motion/react';
import type { AgentProfile, AgentRuntimeState } from '../types/trading';

interface RobotAvatarProps {
  agent: AgentProfile;
  runtime: AgentRuntimeState;
  isSelected: boolean;
  isSpeaker: boolean;
  onSelect: (agentId: string) => void;
}

export const RobotAvatar: React.FC<RobotAvatarProps> = ({
  agent,
  runtime,
  isSelected,
  isSpeaker,
  onSelect,
}) => {
  const isBusy = runtime.status === 'analyzing' || runtime.status === 'debating' || runtime.status === 'executing';
  const scale = agent.tier === 'front' ? 1.04 : 0.92;

  const statusColor =
    runtime.status === 'executing'
      ? '#10B981'
      : runtime.status === 'vetoing'
      ? '#EF4444'
      : runtime.status === 'debating' || runtime.status === 'proposing'
      ? agent.accentHex
      : runtime.status === 'analyzing'
      ? '#F59E0B'
      : '#64748B';

  const signalLabel =
    runtime.lastSignal === 'BUY'
      ? 'LONG'
      : runtime.lastSignal === 'SELL'
      ? 'SHORT'
      : 'HOLD';

  return (
    <g
      transform={`translate(${agent.seatX}, ${agent.seatY}) scale(${scale})`}
      onClick={() => onSelect(agent.id)}
      style={{ cursor: 'pointer' }}
      role="button"
      tabIndex={0}
      aria-label={`Inspect ${agent.name}, ${agent.role}`}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(agent.id);
        }
      }}
    >
      {/* Active speaker / selection floor ring */}
      {(isSelected || isSpeaker || isBusy) && (
        <motion.ellipse
          cx={0}
          cy={26}
          rx={isSelected ? 48 : 42}
          ry={15}
          fill="none"
          stroke={isSelected ? '#0284C7' : statusColor}
          strokeWidth={isSelected ? 2.2 : 1.6}
          strokeOpacity={isSelected ? 0.95 : 0.7}
          animate={
            isSpeaker || isBusy
              ? { scale: [1, 1.07, 1], opacity: [0.45, 0.9, 0.45] }
              : { opacity: 0.9 }
          }
          transition={{ duration: 1.8, repeat: Infinity, ease: 'easeInOut' }}
        />
      )}

      {/* Ergonomic seat / chair backrest */}
      <path
        d="M -22 -4 C -24 -22, 24 -22, 22 -4 L 25 14 C 25 18, -25 18, -25 14 Z"
        fill="#CBD5E1"
        stroke="#94A3B8"
        strokeWidth={1.2}
      />

      {/* Animated Robot Body & Head */}
      <motion.g
        animate={
          isSpeaker
            ? { y: [0, -4, 0], rotate: [0, -1.5, 1.5, 0] }
            : isBusy
            ? { y: [0, -2.5, 0] }
            : { y: [0, -1.2, 0] }
        }
        transition={{
          duration: isSpeaker ? 0.9 : 2.8 + (agent.seatNumber % 4) * 0.35,
          repeat: Infinity,
          ease: 'easeInOut',
        }}
      >
        {/* Shoulders & Torso */}
        <rect
          x={-18}
          y={-22}
          width={36}
          height={28}
          rx={8}
          fill="#FFFFFF"
          stroke={isSelected ? '#0284C7' : '#94A3B8'}
          strokeWidth={1.4}
        />
        {/* Chest core plate */}
        <rect x={-10} y={-15} width={20} height={13} rx={3} fill="#F1F5F9" stroke="#CBD5E1" strokeWidth={1} />
        <motion.circle
          cx={0}
          cy={-8.5}
          r={3.2}
          fill={statusColor}
          animate={isBusy ? { opacity: [0.5, 1, 0.5] } : { opacity: 0.9 }}
          transition={{ duration: 1.1, repeat: Infinity }}
        />

        {/* Neck joint */}
        <rect x={-5} y={-28} width={10} height={7} rx={2} fill="#94A3B8" />

        {/* Head Antenna */}
        {agent.antennaType === 'spire' && (
          <g>
            <line x1={0} y1={-56} x2={0} y2={-67} stroke="#64748B" strokeWidth={2} />
            <circle cx={0} cy={-68} r={2.8} fill={agent.accentHex} />
          </g>
        )}
        {agent.antennaType === 'twin' && (
          <g>
            <line x1={-10} y1={-55} x2={-13} y2={-65} stroke="#64748B" strokeWidth={1.8} />
            <line x1={10} y1={-55} x2={13} y2={-65} stroke="#64748B" strokeWidth={1.8} />
            <circle cx={-13} cy={-66} r={2.2} fill={agent.accentHex} />
            <circle cx={13} cy={-66} r={2.2} fill={agent.accentHex} />
          </g>
        )}
        {agent.antennaType === 'dish' && (
          <g>
            <line x1={0} y1={-56} x2={0} y2={-63} stroke="#64748B" strokeWidth={2} />
            <path d="M -8 -66 Q 0 -59 8 -66" fill="none" stroke={agent.accentHex} strokeWidth={2} />
            <circle cx={0} cy={-66} r={2} fill="#0F172A" />
          </g>
        )}
        {agent.antennaType === 'fin' && (
          <path d="M -2 -56 L 4 -67 L 6 -56 Z" fill={agent.accentHex} opacity={0.95} />
        )}
        {agent.antennaType === 'loop' && (
          <circle cx={0} cy={-62} r={5} fill="none" stroke={agent.accentHex} strokeWidth={1.8} />
        )}

        {/* Robot Head */}
        <rect
          x={-17}
          y={-56}
          width={34}
          height={28}
          rx={9}
          fill="#FFFFFF"
          stroke={isSelected ? '#0284C7' : agent.accentHex}
          strokeOpacity={isSelected ? 1 : 0.85}
          strokeWidth={1.6}
        />
        {/* Side ear pods */}
        <rect x={-21} y={-47} width={4} height={11} rx={2} fill={agent.accentHex} opacity={0.9} />
        <rect x={17} y={-47} width={4} height={11} rx={2} fill={agent.accentHex} opacity={0.9} />

        {/* Visor screen */}
        <rect x={-13} y={-49} width={26} height={14} rx={4} fill="#0F172A" />

        {/* Expressive Visor Eyes */}
        {agent.visorShape === 'bar' && (
          <motion.rect
            x={-9}
            y={-43.5}
            width={18}
            height={3.2}
            rx={1.6}
            fill={agent.accentHex}
            animate={isSpeaker ? { scaleX: [0.7, 1.05, 0.85, 1] } : { opacity: [0.8, 1, 0.8] }}
            transition={{ duration: 0.7, repeat: Infinity }}
          />
        )}
        {agent.visorShape === 'dual' && (
          <g>
            <motion.circle
              cx={-5.5}
              cy={-42}
              r={2.7}
              fill={agent.accentHex}
              animate={{ scaleY: [1, 1, 0.15, 1] }}
              transition={{ duration: 3.4, repeat: Infinity, times: [0, 0.9, 0.95, 1] }}
            />
            <motion.circle
              cx={5.5}
              cy={-42}
              r={2.7}
              fill={agent.accentHex}
              animate={{ scaleY: [1, 1, 0.15, 1] }}
              transition={{ duration: 3.4, repeat: Infinity, times: [0, 0.9, 0.95, 1] }}
            />
          </g>
        )}
        {agent.visorShape === 'cyclops' && (
          <motion.circle
            cx={0}
            cy={-42}
            r={4.2}
            fill={runtime.status === 'vetoing' ? '#EF4444' : agent.accentHex}
            animate={isBusy ? { r: [3.6, 4.6, 3.6] } : {}}
            transition={{ duration: 1, repeat: Infinity }}
          />
        )}
        {agent.visorShape === 'chevron' && (
          <g stroke={agent.accentHex} strokeWidth={2} fill="none" strokeLinecap="round">
            <polyline points="-9,-44 -4,-41 -9,-38" />
            <polyline points="9,-44 4,-41 9,-38" />
          </g>
        )}
        {agent.visorShape === 'grid' && (
          <g fill={agent.accentHex}>
            <rect x={-9} y={-45} width={4} height={2.5} rx={0.8} />
            <rect x={-2} y={-45} width={4} height={2.5} rx={0.8} />
            <rect x={5} y={-45} width={4} height={2.5} rx={0.8} />
            <rect x={-9} y={-40.5} width={4} height={2.5} rx={0.8} opacity={0.65} />
            <rect x={-2} y={-40.5} width={4} height={2.5} rx={0.8} opacity={0.95} />
            <rect x={5} y={-40.5} width={4} height={2.5} rx={0.8} opacity={0.65} />
          </g>
        )}
      </motion.g>

      {/* Trading Desk Workstation in front of robot */}
      <path
        d="M -36 8 L 36 8 L 42 26 L -42 26 Z"
        fill="#E2E8F0"
        stroke={isSelected ? '#0284C7' : '#94A3B8'}
        strokeWidth={1.4}
      />

      {/* Left & Right Mechanical Arms resting on desk */}
      <motion.path
        d="M -18 -10 L -25 5 L -16 11"
        fill="none"
        stroke="#64748B"
        strokeWidth={4}
        strokeLinecap="round"
        strokeLinejoin="round"
        animate={isBusy ? { y: [0, -1.5, 0] } : {}}
        transition={{ duration: 0.4, repeat: Infinity }}
      />
      <motion.path
        d="M 18 -10 L 25 5 L 16 11"
        fill="none"
        stroke="#64748B"
        strokeWidth={4}
        strokeLinecap="round"
        strokeLinejoin="round"
        animate={isBusy ? { y: [0, 1.5, 0] } : {}}
        transition={{ duration: 0.4, repeat: Infinity }}
      />

      {/* Glowing Dual Desk Monitors */}
      <polygon
        points="-26,2 -4,0 -4,14 -28,15"
        fill="#0F172A"
        stroke={agent.accentHex}
        strokeOpacity={0.85}
        strokeWidth={1}
      />
      <polygon
        points="4,0 26,2 28,15 4,14"
        fill="#0F172A"
        stroke={agent.accentHex}
        strokeOpacity={0.85}
        strokeWidth={1}
      />
      {/* Mini chart lines on desk monitors */}
      <polyline
        points="-24,10 -19,7 -14,9 -8,4"
        fill="none"
        stroke="#10B981"
        strokeWidth={1.2}
      />
      <polyline
        points="7,9 12,11 18,6 24,7"
        fill="none"
        stroke={agent.accentHex}
        strokeWidth={1.2}
      />

      {/* Nameplate & clean unboxed telemetry below desk */}
      <text
        x={0}
        y={41}
        textAnchor="middle"
        fill="#0F172A"
        fontSize="11.5"
        fontWeight="600"
        style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}
      >
        {agent.name}
      </text>
      <text
        x={0}
        y={54}
        textAnchor="middle"
        fill="#475569"
        fontSize="9.5"
        style={{ fontFamily: 'JetBrains Mono, monospace' }}
      >
        {runtime.targetSymbol.replace('USDT', '')} · {signalLabel} {runtime.confidence}%
      </text>
    </g>
  );
};

import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Trophy,
  Crown,
  Medal,
  Award,
  Search,
  Radio,
  Users,
  IndianRupee,
  ShoppingBag,
  ShieldCheck,
  Eye,
  X,
  CheckCircle2,
  XCircle,
  CreditCard,
  AlertCircle
} from 'lucide-react';
import api from '../../services/api';
import { getSocket } from '../../services/socket';

const formatInr = (val) =>
  Number(val || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });

export const AdminTopBuyersRanking = () => {
  const [rankings, setRankings] = useState([]);
  const [topThree, setTopThree] = useState([]);
  const [summary, setSummary] = useState({
    totalRetailers: 0,
    totalActiveRetailers: 0,
    rankedRetailersCount: 0,
    totalVerifiedRevenue: 0,
    totalVerifiedOrders: 0,
    totalCreditRevenue: 0,
    totalOnlineRevenue: 0,
    totalCodRevenue: 0,
    topBuyer: null
  });
  const [pagination, setPagination] = useState({ page: 1, limit: 50, total: 0, totalPages: 1 });
  const [lastUpdated, setLastUpdated] = useState(null);

  const [searchInput, setSearchInput] = useState('');
  const [activeSearch, setActiveSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState('all'); // 'all' | 'ranked' | 'unranked'
  const [sortBy, setSortBy] = useState('rank');
  const [sortDir, setSortDir] = useState('asc');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Order Audit Modal state
  const [auditModalOpen, setAuditModalOpen] = useState(false);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditData, setAuditData] = useState(null);
  const [auditError, setAuditError] = useState('');

  const isMountedRef = useRef(true);

  const loadAdminRankings = useCallback(
    async (isSilent = false) => {
      if (!isSilent) setLoading(true);
      try {
        const res = await api.rankings.admin.getRetailerRankings({
          search: activeSearch,
          filter: filterStatus,
          sortBy,
          sortDir,
          page: pagination.page,
          limit: pagination.limit
        });
        if (!isMountedRef.current) return;

        if (res && res.success) {
          setRankings(res.rankings || []);
          setTopThree(res.topThree || []);
          if (res.summary) setSummary(res.summary);
          if (res.pagination) setPagination(res.pagination);
          setLastUpdated(res.lastUpdated || new Date().toISOString());
          setError('');
        } else {
          setError(res?.message || 'Failed to load retailer rankings.');
        }
      } catch (err) {
        if (!isMountedRef.current) return;
        setError(err.message || 'Error loading retailer rankings.');
      } finally {
        if (isMountedRef.current && !isSilent) {
          setLoading(false);
        }
      }
    },
    [activeSearch, filterStatus, sortBy, sortDir, pagination.page, pagination.limit]
  );

  useEffect(() => {
    isMountedRef.current = true;
    loadAdminRankings(false);

    const socket = getSocket();
    const handleLive = () => loadAdminRankings(true);
    if (socket) {
      socket.on('ranking:updated', handleLive);
    }

    window.addEventListener('mws_rankings_updated', handleLive);
    window.addEventListener('mws_notifications_refresh', handleLive);

    const intervalId = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadAdminRankings(true);
      }
    }, 25000);

    return () => {
      isMountedRef.current = false;
      if (socket) {
        socket.off('ranking:updated', handleLive);
      }
      window.removeEventListener('mws_rankings_updated', handleLive);
      window.removeEventListener('mws_notifications_refresh', handleLive);
      clearInterval(intervalId);
    };
  }, [loadAdminRankings]);

  const handleOpenAudit = async (retailerId) => {
    setAuditModalOpen(true);
    setAuditLoading(true);
    setAuditError('');
    setAuditData(null);
    try {
      const res = await api.rankings.admin.getRetailerOrderAudit(retailerId);
      if (res && res.success) {
        setAuditData(res);
      } else {
        setAuditError(res?.message || 'Failed to load order audit breakdown.');
      }
    } catch (err) {
      setAuditError(err.message || 'Error fetching retailer order breakdown.');
    } finally {
      setAuditLoading(false);
    }
  };

  const renderRankBadge = (rank) => {
    if (rank === 1) {
      return (
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            padding: '4px 10px',
            borderRadius: '999px',
            background: 'linear-gradient(135deg, #fef3c7 0%, #fde68a 100%)',
            border: '1px solid #f59e0b',
            color: '#92400e',
            fontWeight: 900,
            fontSize: '0.78rem'
          }}
        >
          <Crown size={13} color="#d97706" /> #1
        </span>
      );
    }
    if (rank === 2) {
      return (
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            padding: '4px 10px',
            borderRadius: '999px',
            background: '#f1f5f9',
            border: '1px solid #94a3b8',
            color: '#334155',
            fontWeight: 900,
            fontSize: '0.78rem'
          }}
        >
          <Medal size={13} color="#475569" /> #2
        </span>
      );
    }
    if (rank === 3) {
      return (
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            padding: '4px 10px',
            borderRadius: '999px',
            background: '#ffedd5',
            border: '1px solid #fb923c',
            color: '#9a3412',
            fontWeight: 900,
            fontSize: '0.78rem'
          }}
        >
          <Award size={13} color="#ea580c" /> #3
        </span>
      );
    }
    if (rank) {
      return (
        <span
          style={{
            display: 'inline-block',
            padding: '3px 10px',
            borderRadius: '999px',
            background: '#eff6ff',
            color: '#1d4ed8',
            fontWeight: 800,
            fontSize: '0.78rem'
          }}
        >
          #{rank}
        </span>
      );
    }
    return (
      <span
        style={{
          display: 'inline-block',
          padding: '3px 9px',
          borderRadius: '999px',
          background: '#f1f5f9',
          color: '#64748b',
          fontWeight: 700,
          fontSize: '0.74rem'
        }}
      >
        Unranked
      </span>
    );
  };

  return (
    <div style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Header & Live Sync Indicator */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px'
        }}
      >
        <div>
          <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 900, color: '#0f172a', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Trophy size={20} color="#f59e0b" />
            Top Buyers Leaderboard &amp; Retailer Rankings Monitor
          </h3>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.82rem', color: '#64748b' }}>
            Server-verified rankings across all retailers (Retailers see only anonymized Top 3 IDs &amp; totals; Admins can audit complete profiles and order breakdowns).
          </p>
        </div>

        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '7px',
            padding: '6px 12px',
            borderRadius: '999px',
            background: '#ecfdf5',
            border: '1px solid #a7f3d0',
            color: '#065f46',
            fontSize: '0.75rem',
            fontWeight: 800
          }}
        >
          <Radio size={14} color="#059669" />
          <span>
            LIVE SYNC{' '}
            {lastUpdated
              ? `• ${new Date(lastUpdated).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`
              : ''}
          </span>
        </div>
      </div>

      {error && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: '10px',
            background: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#b91c1c',
            fontSize: '0.84rem',
            display: 'flex',
            alignItems: 'center',
            gap: '8px'
          }}
        >
          <AlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}

      {/* KPI Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
          gap: '14px'
        }}
      >
        <div style={{ background: '#f8fafc', borderRadius: '14px', border: '1px solid #e2e8f0', padding: '14px 16px' }}>
          <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
            Verified Retailer Revenue
          </div>
          <div style={{ fontSize: '1.45rem', fontWeight: 900, color: '#059669', marginTop: '4px' }}>
            ₹{formatInr(summary.totalVerifiedRevenue)}
          </div>
          <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '4px' }}>
            Credit: ₹{formatInr(summary.totalCreditRevenue)} • Online/COD: ₹{formatInr(summary.totalOnlineRevenue + summary.totalCodRevenue)}
          </div>
        </div>

        <div style={{ background: '#f8fafc', borderRadius: '14px', border: '1px solid #e2e8f0', padding: '14px 16px' }}>
          <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
            Top #1 Buyer Leader
          </div>
          <div style={{ fontSize: '1.25rem', fontWeight: 900, color: '#b45309', marginTop: '4px', fontFamily: 'monospace' }}>
            {summary.topBuyer ? summary.topBuyer.retailerId : 'No Leader Yet'}
          </div>
          <div style={{ fontSize: '0.75rem', color: '#475569', fontWeight: 700, marginTop: '4px' }}>
            {summary.topBuyer
              ? `${summary.topBuyer.shopName || summary.topBuyer.fullName} (₹${formatInr(summary.topBuyer.totalPurchaseAmount)})`
              : 'Waiting for verified purchases'}
          </div>
        </div>

        <div style={{ background: '#f8fafc', borderRadius: '14px', border: '1px solid #e2e8f0', padding: '14px 16px' }}>
          <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
            Ranked Retailers
          </div>
          <div style={{ fontSize: '1.45rem', fontWeight: 900, color: '#0284c7', marginTop: '4px' }}>
            {summary.rankedRetailersCount} <span style={{ fontSize: '0.85rem', color: '#64748b' }}>/ {summary.totalActiveRetailers} active</span>
          </div>
          <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '4px' }}>
            Total retailer accounts: {summary.totalRetailers}
          </div>
        </div>

        <div style={{ background: '#f8fafc', borderRadius: '14px', border: '1px solid #e2e8f0', padding: '14px 16px' }}>
          <div style={{ fontSize: '0.7rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
            Verified Orders Counted
          </div>
          <div style={{ fontSize: '1.45rem', fontWeight: 900, color: '#0f172a', marginTop: '4px' }}>
            {summary.totalVerifiedOrders}
          </div>
          <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '4px' }}>
            Excludes pending, cancelled &amp; refunded
          </div>
        </div>
      </div>

      {/* Top 3 Podium Overview for Admin */}
      {topThree.length > 0 && (
        <div
          style={{
            background: 'linear-gradient(135deg, #fffbeb 0%, #fefce8 100%)',
            borderRadius: '16px',
            border: '1.5px solid #fde68a',
            padding: '16px'
          }}
        >
          <div style={{ fontSize: '0.78rem', fontWeight: 800, color: '#92400e', textTransform: 'uppercase', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Crown size={15} color="#d97706" />
            Current Live Top 3 Leaderboard (Publicly Shown by Retailer ID Only)
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px' }}>
            {topThree.map((item) => (
              <div
                key={item.retailerId}
                style={{
                  background: '#ffffff',
                  borderRadius: '12px',
                  border: '1px solid #fcd34d',
                  padding: '12px 14px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '10px'
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    {renderRankBadge(item.rank)}
                    <span style={{ fontFamily: 'monospace', fontWeight: 800, fontSize: '0.84rem', color: '#0f172a' }}>
                      {item.retailerId}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.8rem', fontWeight: 700, color: '#334155', marginTop: '4px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {item.shopName || item.fullName}
                  </div>
                  <div style={{ fontSize: '0.7rem', color: '#64748b' }}>
                    {item.verifiedOrdersCount} verified order{item.verifiedOrdersCount === 1 ? '' : 's'}
                  </div>
                </div>
                <div style={{ textAlign: 'right', flexShrink: 0 }}>
                  <div style={{ fontSize: '1.05rem', fontWeight: 900, color: '#059669' }}>
                    ₹{formatInr(item.totalPurchaseAmount)}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Search, Filter & Sort Toolbar */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '12px',
          padding: '12px 14px',
          background: '#f8fafc',
          borderRadius: '14px',
          border: '1px solid #e2e8f0'
        }}
      >
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
          {[
            { id: 'all', label: 'All Retailers' },
            { id: 'ranked', label: 'Ranked Only (> ₹0)' },
            { id: 'unranked', label: 'Unranked (₹0)' }
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => {
                setFilterStatus(f.id);
                setPagination((p) => ({ ...p, page: 1 }));
              }}
              style={{
                padding: '6px 13px',
                borderRadius: '999px',
                fontSize: '0.76rem',
                fontWeight: 700,
                border: filterStatus === f.id ? '1px solid #059669' : '1px solid #cbd5e1',
                background: filterStatus === f.id ? '#059669' : '#ffffff',
                color: filterStatus === f.id ? '#ffffff' : '#475569',
                cursor: 'pointer'
              }}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <select
            value={`${sortBy}:${sortDir}`}
            onChange={(e) => {
              const [col, dir] = e.target.value.split(':');
              setSortBy(col);
              setSortDir(dir);
            }}
            style={{
              padding: '7px 10px',
              borderRadius: '10px',
              border: '1.5px solid #cbd5e1',
              fontSize: '0.8rem',
              background: '#ffffff',
              color: '#0f172a',
              fontWeight: 600
            }}
          >
            <option value="rank:asc">Sort: Rank (#1 First)</option>
            <option value="totalPurchaseAmount:desc">Sort: Highest Purchase Total</option>
            <option value="totalPurchaseAmount:asc">Sort: Lowest Purchase Total</option>
            <option value="verifiedOrdersCount:desc">Sort: Most Verified Orders</option>
          </select>

          <div style={{ display: 'flex', gap: '6px' }}>
            <input
              type="text"
              placeholder="Search ID, shop, owner, district..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  setActiveSearch(searchInput.trim());
                  setPagination((p) => ({ ...p, page: 1 }));
                }
              }}
              style={{
                padding: '7px 12px',
                borderRadius: '10px',
                border: '1.5px solid #cbd5e1',
                fontSize: '0.82rem',
                outline: 'none',
                width: '230px',
                background: '#ffffff'
              }}
            />
            <button
              type="button"
              onClick={() => {
                setActiveSearch(searchInput.trim());
                setPagination((p) => ({ ...p, page: 1 }));
              }}
              style={{
                padding: '7px 14px',
                borderRadius: '10px',
                border: 'none',
                background: '#0f172a',
                color: '#ffffff',
                fontSize: '0.8rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px'
              }}
            >
              <Search size={14} /> Search
            </button>
          </div>
        </div>
      </div>

      {/* Rankings Table */}
      <div style={{ overflowX: 'auto', border: '1px solid #e2e8f0', borderRadius: '14px' }}>
        {loading ? (
          <div style={{ padding: '44px', textAlign: 'center', color: '#64748b' }}>
            Loading retailer rankings...
          </div>
        ) : rankings.length === 0 ? (
          <div style={{ padding: '44px', textAlign: 'center', color: '#64748b' }}>
            No retailers found matching your filter criteria.
          </div>
        ) : (
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.83rem' }}>
            <thead>
              <tr style={{ background: '#f8fafc', borderBottom: '1.5px solid #e2e8f0', color: '#64748b', fontSize: '0.72rem', textTransform: 'uppercase' }}>
                <th style={{ padding: '12px 14px' }}>Rank</th>
                <th style={{ padding: '12px 14px' }}>Retailer ID</th>
                <th style={{ padding: '12px 14px' }}>Retailer &amp; Shop Details</th>
                <th style={{ padding: '12px 14px' }}>Location</th>
                <th style={{ padding: '12px 14px' }}>Payment Mix</th>
                <th style={{ padding: '12px 14px', textAlign: 'center' }}>Orders</th>
                <th style={{ padding: '12px 14px', textAlign: 'right' }}>Total Purchases</th>
                <th style={{ padding: '12px 14px', textAlign: 'right' }}>Audit</th>
              </tr>
            </thead>
            <tbody>
              {rankings.map((r) => (
                <tr key={r.retailerId} style={{ borderBottom: '1px solid #f1f5f9' }}>
                  <td style={{ padding: '12px 14px', whiteSpace: 'nowrap' }}>{renderRankBadge(r.rank)}</td>
                  <td style={{ padding: '12px 14px', fontFamily: 'monospace', fontWeight: 800, color: '#0284c7', whiteSpace: 'nowrap' }}>
                    {r.retailerId}
                  </td>
                  <td style={{ padding: '12px 14px' }}>
                    <div style={{ fontWeight: 800, color: '#0f172a' }}>{r.shopName || r.fullName}</div>
                    <div style={{ fontSize: '0.73rem', color: '#475569' }}>
                      {r.fullName} {r.phoneNumber ? `• ${r.phoneNumber}` : ''}
                    </div>
                    <div style={{ fontSize: '0.71rem', color: '#64748b' }}>{r.email}</div>
                  </td>
                  <td style={{ padding: '12px 14px', fontSize: '0.76rem', color: '#475569' }}>
                    {[r.city, r.district, r.state].filter(Boolean).join(', ') || '—'}
                    <div>
                      <span
                        style={{
                          display: 'inline-block',
                          marginTop: '3px',
                          padding: '1px 7px',
                          borderRadius: '999px',
                          fontSize: '0.66rem',
                          fontWeight: 700,
                          background: r.accountStatus === 'Active' ? '#dcfce7' : '#fee2e2',
                          color: r.accountStatus === 'Active' ? '#15803d' : '#b91c1c'
                        }}
                      >
                        {r.accountStatus}
                      </span>
                    </div>
                  </td>
                  <td style={{ padding: '12px 14px', fontSize: '0.74rem', color: '#475569' }}>
                    <div>Credit: <strong>₹{formatInr(r.creditPurchaseAmount)}</strong></div>
                    <div>Online/UPI: <strong>₹{formatInr(r.onlinePurchaseAmount)}</strong></div>
                    <div>COD Deliv.: <strong>₹{formatInr(r.codPurchaseAmount)}</strong></div>
                  </td>
                  <td style={{ padding: '12px 14px', textAlign: 'center' }}>
                    <div style={{ fontWeight: 800, color: '#059669' }}>{r.verifiedOrdersCount} verified</div>
                    {r.excludedOrdersCount > 0 && (
                      <div style={{ fontSize: '0.7rem', color: '#94a3b8' }}>
                        ({r.excludedOrdersCount} excluded)
                      </div>
                    )}
                  </td>
                  <td style={{ padding: '12px 14px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <div style={{ fontSize: '1.02rem', fontWeight: 900, color: r.totalPurchaseAmount > 0 ? '#059669' : '#94a3b8' }}>
                      ₹{formatInr(r.totalPurchaseAmount)}
                    </div>
                    {r.lastPurchaseAt && (
                      <div style={{ fontSize: '0.69rem', color: '#64748b' }}>
                        Last: {new Date(r.lastPurchaseAt).toLocaleDateString('en-IN')}
                      </div>
                    )}
                  </td>
                  <td style={{ padding: '12px 14px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <button
                      type="button"
                      onClick={() => handleOpenAudit(r.retailerId)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '6px 11px',
                        borderRadius: '8px',
                        border: '1px solid #cbd5e1',
                        background: '#ffffff',
                        color: '#2563eb',
                        fontSize: '0.75rem',
                        fontWeight: 700,
                        cursor: 'pointer'
                      }}
                    >
                      <Eye size={13} /> Audit Orders
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Audit Modal */}
      {auditModalOpen && (
        <div
          onClick={() => setAuditModalOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.6)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: '16px'
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#ffffff',
              borderRadius: '18px',
              maxWidth: '820px',
              width: '100%',
              maxHeight: '85vh',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              boxShadow: '0 24px 50px rgba(0,0,0,0.25)'
            }}
          >
            <div
              style={{
                padding: '16px 20px',
                borderBottom: '1px solid #e2e8f0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                background: '#f8fafc'
              }}
            >
              <div>
                <h4 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 900, color: '#0f172a' }}>
                  Retailer Purchase Audit Breakdown
                </h4>
                {auditData?.retailer && (
                  <div style={{ fontSize: '0.78rem', color: '#475569', marginTop: '2px' }}>
                    <strong style={{ fontFamily: 'monospace', color: '#0284c7' }}>{auditData.retailer.retailerId}</strong> •{' '}
                    {auditData.retailer.shopName || auditData.retailer.fullName} ({auditData.retailer.phoneNumber})
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setAuditModalOpen(false)}
                style={{
                  background: '#ffffff',
                  border: '1px solid #cbd5e1',
                  borderRadius: '50%',
                  width: '32px',
                  height: '32px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer'
                }}
              >
                <X size={16} />
              </button>
            </div>

            <div style={{ padding: '18px 20px', overflowY: 'auto', flex: 1 }}>
              {auditLoading ? (
                <div style={{ padding: '40px', textAlign: 'center', color: '#64748b' }}>
                  Auditing orders and credit deductions...
                </div>
              ) : auditError ? (
                <div style={{ padding: '16px', background: '#fef2f2', color: '#b91c1c', borderRadius: '10px' }}>
                  {auditError}
                </div>
              ) : auditData ? (
                <>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '10px', marginBottom: '16px' }}>
                    <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: '10px', padding: '10px 12px' }}>
                      <div style={{ fontSize: '0.68rem', fontWeight: 700, color: '#065f46', textTransform: 'uppercase' }}>
                        Counted Total
                      </div>
                      <div style={{ fontSize: '1.2rem', fontWeight: 900, color: '#059669' }}>
                        ₹{formatInr(auditData.summary.verifiedTotal)}
                      </div>
                    </div>
                    <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '10px 12px' }}>
                      <div style={{ fontSize: '0.68rem', fontWeight: 700, color: '#475569', textTransform: 'uppercase' }}>
                        Verified Orders
                      </div>
                      <div style={{ fontSize: '1.2rem', fontWeight: 900, color: '#0f172a' }}>
                        {auditData.summary.verifiedCount}
                      </div>
                    </div>
                    <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '10px 12px' }}>
                      <div style={{ fontSize: '0.68rem', fontWeight: 700, color: '#475569', textTransform: 'uppercase' }}>
                        Excluded Orders
                      </div>
                      <div style={{ fontSize: '1.2rem', fontWeight: 900, color: '#64748b' }}>
                        {auditData.summary.excludedCount}
                      </div>
                    </div>
                  </div>

                  {auditData.orders.length === 0 ? (
                    <div style={{ padding: '30px', textAlign: 'center', color: '#94a3b8' }}>
                      No orders found for this retailer.
                    </div>
                  ) : (
                    <div style={{ overflowX: 'auto', border: '1px solid #e2e8f0', borderRadius: '10px' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem', textAlign: 'left' }}>
                        <thead>
                          <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#64748b' }}>
                            <th style={{ padding: '10px 12px' }}>Order #</th>
                            <th style={{ padding: '10px 12px' }}>Method</th>
                            <th style={{ padding: '10px 12px' }}>Order / Pay Status</th>
                            <th style={{ padding: '10px 12px', textAlign: 'right' }}>Amount</th>
                            <th style={{ padding: '10px 12px' }}>Ranking Verdict</th>
                          </tr>
                        </thead>
                        <tbody>
                          {auditData.orders.map((ord) => (
                            <tr key={ord.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                              <td style={{ padding: '10px 12px', fontFamily: 'monospace', fontWeight: 700, color: '#0284c7' }}>
                                {ord.orderNumber}
                                <div style={{ fontSize: '0.68rem', color: '#94a3b8', fontFamily: 'sans-serif' }}>
                                  {new Date(ord.createdDate).toLocaleDateString('en-IN')}
                                </div>
                              </td>
                              <td style={{ padding: '10px 12px', fontWeight: 600 }}>{ord.paymentMethod}</td>
                              <td style={{ padding: '10px 12px' }}>
                                <div style={{ fontWeight: 700 }}>{ord.orderStatus}</div>
                                <div style={{ fontSize: '0.7rem', color: '#64748b' }}>{ord.paymentStatus}</div>
                              </td>
                              <td style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 800 }}>
                                ₹{formatInr(ord.totalAmount)}
                              </td>
                              <td style={{ padding: '10px 12px' }}>
                                <span
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    padding: '3px 8px',
                                    borderRadius: '8px',
                                    fontSize: '0.71rem',
                                    fontWeight: 700,
                                    background: ord.countedInRanking ? '#dcfce7' : '#f1f5f9',
                                    color: ord.countedInRanking ? '#15803d' : '#64748b'
                                  }}
                                >
                                  {ord.countedInRanking ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                                  {ord.rankingNote}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminTopBuyersRanking;

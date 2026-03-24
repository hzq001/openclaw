#!/usr/bin/env python3
import argparse
import json
from contextlib import contextmanager, redirect_stdout
from datetime import datetime, timedelta
from io import StringIO
import importlib
import warnings

import akshare as ak
import pandas as pd


COMMODITIES = {
    "沪铜": {
        "name": "铜",
        "code": "CU",
        "exchange": "上期所",
        "futures_symbol": "沪铜",
        "price_unit": "元/吨",
    },
    "沪金": {
        "name": "黄金",
        "code": "AU",
        "exchange": "上期所",
        "futures_symbol": "黄金",
        "sge_symbol": "Au99.99",
        "price_unit": "元/克",
    },
    "沪银": {
        "name": "白银",
        "code": "AG",
        "exchange": "上期所",
        "futures_symbol": "白银",
        "sge_symbol": "Ag99.99",
        "price_unit": "元/千克",
    },
    "碳酸锂": {
        "name": "锂",
        "code": "LC",
        "exchange": "广期所",
        "futures_symbol": "碳酸锂",
        "price_unit": "元/吨",
    },
    "沪锡": {
        "name": "锡",
        "code": "SN",
        "exchange": "上期所",
        "futures_symbol": "沪锡",
        "price_unit": "元/吨",
    },
}
UNKNOWN_SYMBOL_CODE = "__AKSHARE_UNKNOWN_SYMBOL__"


def summarize_exception(exc: Exception) -> str:
    return f"{exc.__class__.__name__}: {exc}"


def is_mapping_miss_error(exc: Exception) -> bool:
    return isinstance(exc, ValueError) and "is not in list" in str(exc)


def _is_mapping_miss_output(text: str) -> bool:
    return "is not in list" in text


def _build_safe_mapping_func(raw_mapping_func):
    def wrapped(chinese_var: str) -> str:
        try:
            return raw_mapping_func(chinese_var)
        except ValueError as exc:
            if is_mapping_miss_error(exc):
                return UNKNOWN_SYMBOL_CODE
            raise

    return wrapped


def _resolve_symbol_modules(symbol_var_module=None, futures_basis_module=None):
    resolved_symbol_var = symbol_var_module or importlib.import_module("akshare.futures.symbol_var")
    resolved_futures_basis = futures_basis_module or importlib.import_module("akshare.futures.futures_basis")
    return resolved_symbol_var, resolved_futures_basis


@contextmanager
def patch_spot_symbol_mapping(symbol_var_module=None, futures_basis_module=None):
    resolved_symbol_var, resolved_futures_basis = _resolve_symbol_modules(
        symbol_var_module=symbol_var_module,
        futures_basis_module=futures_basis_module,
    )
    original_symbol_mapping = resolved_symbol_var.chinese_to_english
    original_basis_mapping = resolved_futures_basis.chinese_to_english
    safe_mapping = _build_safe_mapping_func(original_symbol_mapping)
    resolved_symbol_var.chinese_to_english = safe_mapping
    resolved_futures_basis.chinese_to_english = safe_mapping
    try:
        yield
    finally:
        resolved_symbol_var.chinese_to_english = original_symbol_mapping
        resolved_futures_basis.chinese_to_english = original_basis_mapping


@contextmanager
def suppress_non_trading_day_warning():
    with warnings.catch_warnings():
        warnings.filterwarnings("ignore", message=r".*非交易日", category=UserWarning)
        yield


def _call_spot_with_captured_stdout(start_day: str, end_day: str, vars_list: list[str]):
    stdout_buffer = StringIO()
    with redirect_stdout(stdout_buffer):
        result = ak.futures_spot_price_daily(
            start_day=start_day,
            end_day=end_day,
            vars_list=vars_list,
        )
    return result, stdout_buffer.getvalue()


def safe_futures_spot_price_daily(start_day: str, end_day: str, vars_list: list[str]):
    first_stdout = ""
    first_result = None
    mapping_miss = False
    with suppress_non_trading_day_warning():
        try:
            first_result, first_stdout = _call_spot_with_captured_stdout(
                start_day=start_day,
                end_day=end_day,
                vars_list=vars_list,
            )
            mapping_miss = _is_mapping_miss_output(first_stdout)
        except Exception as exc:
            if not is_mapping_miss_error(exc):
                raise
            mapping_miss = True

    if not mapping_miss:
        return first_result

    with patch_spot_symbol_mapping():
        with suppress_non_trading_day_warning():
            retry_result, _ = _call_spot_with_captured_stdout(
                start_day=start_day,
                end_day=end_day,
                vars_list=vars_list,
            )
    return retry_result


def parse_float(value):
    if value is None:
        return 0.0
    if isinstance(value, (float, int)):
        return float(value)
    text = str(value).replace(",", "").strip()
    if text in {"", "-", "--", "None", "nan", "NaN"}:
        return 0.0
    try:
        return float(text)
    except ValueError:
        return 0.0


def normalize_symbol_list(raw_symbols: str) -> list[str]:
    symbols = [item.strip() for item in raw_symbols.split(",") if item.strip()]
    if not symbols:
        raise ValueError("No commodity symbols provided")
    invalid = [item for item in symbols if item not in COMMODITIES]
    if invalid:
        raise ValueError(f"Unsupported commodity symbols: {', '.join(invalid)}")
    return symbols


def fetch_futures_realtime(symbol: str, config: dict) -> dict:
    dataframe = ak.futures_zh_realtime(symbol=config["futures_symbol"])
    if dataframe is None or dataframe.empty:
        raise ValueError(f"{symbol} futures realtime returned empty data")

    records = []
    for _, row in dataframe.iterrows():
        records.append(
            {
                "symbol": str(row.get("symbol", "")),
                "name": str(row.get("name", "")),
                "price": parse_float(row.get("trade")),
                "change_pct": parse_float(row.get("changepercent")),
                "open": parse_float(row.get("open")),
                "high": parse_float(row.get("high")),
                "low": parse_float(row.get("low")),
                "volume": parse_float(row.get("volume")),
                "position": parse_float(row.get("position")),
                "settlement": parse_float(row.get("settlement")),
                "time": str(row.get("ticktime", "")),
            }
        )

    return {
        "symbol": symbol,
        "type": "futures_realtime",
        "count": len(records),
        "data": records,
    }


def fetch_spot_price(symbol: str, config: dict) -> dict:
    end_day = datetime.now().strftime("%Y%m%d")
    start_day = (datetime.now() - timedelta(days=10)).strftime("%Y%m%d")
    dataframe = safe_futures_spot_price_daily(
        start_day=start_day,
        end_day=end_day,
        vars_list=[config["code"]],
    )
    if dataframe is None or dataframe.empty:
        raise ValueError(f"{symbol} spot price returned empty data")

    latest = dataframe.iloc[-1].to_dict()
    return {
        "symbol": symbol,
        "code": config["code"],
        "type": "spot_price_daily",
        "date": str(latest.get("date", "")),
        "spot_price": parse_float(latest.get("spot_price", latest.get("sp"))),
        "main_contract_price": parse_float(latest.get("dominant_contract_price", latest.get("dom_price"))),
        "near_contract_price": parse_float(latest.get("near_contract_price", latest.get("near_price"))),
        "basis_rate": parse_float(latest.get("dom_basis_rate")),
        "near_basis_rate": parse_float(latest.get("near_basis_rate")),
        "dominant_contract": str(latest.get("dominant_contract", latest.get("dom_symbol", ""))),
        "near_contract": str(latest.get("near_contract", latest.get("near_symbol", ""))),
    }


def fetch_sge_spot(sge_symbol: str) -> dict:
    dataframe = ak.spot_quotations_sge(symbol=sge_symbol)
    if dataframe is None or dataframe.empty:
        raise ValueError(f"{sge_symbol} sge spot returned empty data")
    latest = dataframe.iloc[-1].to_dict()
    return {
        "symbol": sge_symbol,
        "type": "sge_spot",
        "name": str(latest.get("品种", "")),
        "price": parse_float(latest.get("现价")),
        "time": str(latest.get("时间", "")),
        "update_time": str(latest.get("更新时间", "")),
    }


def fetch_snapshot(symbols: list[str], data_type: str, include_sge: bool) -> dict:
    commodities = {}
    for symbol in symbols:
        config = COMMODITIES[symbol]
        entry = {
            "name": config["name"],
            "code": config["code"],
            "exchange": config["exchange"],
            "price_unit": config["price_unit"],
            "units": {
                "price": config["price_unit"],
                "change_pct": "%",
                "spot_price": config["price_unit"],
                "basis_rate": "%",
                "volume": "手",
                "position": "手",
                "settlement": config["price_unit"],
            },
        }
        errors = []
        if data_type in {"all", "futures"}:
            try:
                entry["futures"] = fetch_futures_realtime(symbol, config)
            except Exception as exc:
                errors.append({"stage": "futures", "cause": summarize_exception(exc)})
        if data_type in {"all", "spot"}:
            try:
                entry["spot"] = fetch_spot_price(symbol, config)
            except Exception as exc:
                errors.append({"stage": "spot", "cause": summarize_exception(exc)})
            if include_sge and "sge_symbol" in config:
                try:
                    entry["sge"] = fetch_sge_spot(config["sge_symbol"])
                except Exception as exc:
                    errors.append({"stage": "sge", "cause": summarize_exception(exc)})
        if errors:
            entry["errors"] = errors
        commodities[symbol] = entry

    return {
        "akshare_version": getattr(ak, "__version__", "unknown"),
        "commodities": commodities,
    }


def main():
    parser = argparse.ArgumentParser(description="Fetch commodity futures and spot snapshots with AkShare")
    parser.add_argument("--symbols", required=True, help="Comma-separated commodity names")
    parser.add_argument("--type", default="all", choices=["all", "futures", "spot"])
    parser.add_argument("--include-sge", action="store_true")
    args = parser.parse_args()

    symbols = normalize_symbol_list(args.symbols)
    payload = fetch_snapshot(symbols, args.type, args.include_sge)
    print(json.dumps(payload, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()

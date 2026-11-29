import StockDataMapper from '#mappers/stock/stock_data_mapper';
import Stock from '#models/stock';
import { AdminStockItemDataDto, AdminStockItemSummaryDto } from '#types/stock';
import CategoryDataMapper from '#mappers/category_data_mapper';

export default class AdminStockDataMapper {
  private stockDataMapper = new StockDataMapper();
  private categoryDataMapper = new CategoryDataMapper();

  mapStockModelToAdminStockItemSummary(stocks: Array<Stock>): Array<AdminStockItemSummaryDto> {
    return stocks.map((stock) => ({
      ...this.stockDataMapper.mapStockModelToStockItemSummaryDto(stock),
      isVisible: Boolean(stock.isVisible),
      deletedAt: stock.deletedAt,
      version: stock.version,
      categories: stock.categories.map((category) =>
        this.categoryDataMapper.mapCategoryModelToDto(category)
      ),
    }));
  }

  mapStockModelToAdminStockItem(stock: Stock): AdminStockItemDataDto {
    return {
      ...this.stockDataMapper.mapStockModelToSingleStockItemDto(stock),
      isVisible: Boolean(stock.isVisible),
      deletedAt: stock.deletedAt,
      version: stock.version,
      categories: stock.categories.map((category) =>
        this.categoryDataMapper.mapCategoryModelToDto(category)
      ),
    };
  }
}
